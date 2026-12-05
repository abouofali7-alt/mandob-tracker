const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission, requireScopedActionToken } = require('../middleware/auth');
const requirePurchaseAction = requireScopedActionToken({ actionTypes: ['edit', 'delete'], resourceNames: ['فاتورة شراء', 'purchase'] });
const {
  resolveSideVehicleId,
  adjustVehicleProductStock,
  syncProductSideStockTotal
} = require('../utils/vehicleStock');

function parseSerialsField(input) {
  if (Array.isArray(input)) {
    return input.map(s => String(s).trim()).filter(Boolean);
  }
  if (typeof input === 'string') {
    return input.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
  }
  return [];
}

/**
 * Normalizes main & multi-vehicle side allocations and their serial lists for a purchase item.
 */
function resolvePurchaseItemAllocations(item) {
  const qty = Number(item.quantity) || 1;
  const mainSerials = parseSerialsField(item.main_serials !== undefined ? item.main_serials : item.main_serials_text);

  let sideAllocations = [];
  if (Array.isArray(item.side_allocations)) {
    sideAllocations = item.side_allocations
      .map(a => ({
        vehicle_id: a.vehicle_id ? Number(a.vehicle_id) : null,
        vehicle_name: a.vehicle_name || '',
        quantity: Math.max(0, Number(a.quantity) || 0),
        serials: parseSerialsField(a.serials !== undefined ? a.serials : a.serials_text)
      }))
      .filter(a => a.quantity > 0 || a.serials.length > 0);
  } else {
    const legacySideSerials = parseSerialsField(item.side_serials !== undefined ? item.side_serials : item.side_serials_text);
    const legacySideQty = item.side_quantity !== undefined ? Math.max(0, Number(item.side_quantity) || 0) : 0;
    if (legacySideQty > 0 || legacySideSerials.length > 0) {
      sideAllocations = [{
        vehicle_id: item.side_warehouse_id ? Number(item.side_warehouse_id) : null,
        vehicle_name: '',
        quantity: legacySideQty,
        serials: legacySideSerials
      }];
    }
  }

  const sideQty = sideAllocations.reduce((s, a) => s + a.quantity, 0);
  let mainQty = item.main_quantity !== undefined ? Math.max(0, Number(item.main_quantity) || 0) : Math.max(0, qty - sideQty);

  return { qty, mainQty, sideQty, mainSerials, sideAllocations };
}

/**
 * Applies warehouse stock additions, per-vehicle stock & transfer logs, and per-warehouse serials for one purchase item.
 */
async function applyPurchaseItemStockAndSerials({ item, purchaseId, purchaseNumber, userId, cost, soldSerialsSet, executor = null }) {
  const exec = executor || db;
  const { qty, mainQty, sideQty, mainSerials, sideAllocations } = resolvePurchaseItemAllocations(item);
  const totalCost = item._computedTotalCost !== undefined ? item._computedTotalCost : (qty * cost);

  // Merge duplicate vehicle entries cleanly and resolve actual side_warehouse_id
  const resolvedAllocMap = new Map();
  const serialAllocBuckets = [];
  for (const alloc of sideAllocations) {
    const resolvedVId = await resolveSideVehicleId(alloc.vehicle_id, exec);
    const vehRow = await exec.getAsync('SELECT name FROM side_warehouses WHERE id = ?', [resolvedVId]);
    const vehName = vehRow?.name || alloc.vehicle_name || `عربية #${resolvedVId}`;

    const existing = resolvedAllocMap.get(resolvedVId);
    if (existing) {
      existing.quantity += alloc.quantity;
    } else {
      resolvedAllocMap.set(resolvedVId, {
        vehicle_id: resolvedVId,
        vehicle_name: vehName,
        quantity: alloc.quantity
      });
    }
    serialAllocBuckets.push({ resolvedVId, vehName, quantity: alloc.quantity, serials: alloc.serials });
  }
  const storedAllocations = Array.from(resolvedAllocMap.values());

  await exec.runAsync(`
    INSERT INTO purchase_items (purchase_id, product_id, quantity, unit_cost, total_cost, main_quantity, side_quantity, side_allocations_json, discount_type, discount_percent, discount_amount)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    purchaseId,
    item.product_id,
    qty,
    cost,
    totalCost,
    mainQty,
    sideQty,
    JSON.stringify(storedAllocations),
    item._computedDiscountType || 'fixed',
    item._computedDiscountPercent || 0,
    item._computedDiscountAmount || 0
  ]);

  // Update main warehouse stock and purchase_price
  await exec.runAsync(`
    UPDATE products 
    SET stock_quantity = stock_quantity + ?,
        purchase_price = ?
    WHERE id = ?
  `, [mainQty, cost, item.product_id]);

  // Apply per-vehicle side stock (adjustVehicleProductStock updates side_warehouse_stock & syncs products.side_stock_quantity)
  for (const alloc of storedAllocations) {
    if (alloc.quantity > 0) {
      await adjustVehicleProductStock(alloc.vehicle_id, item.product_id, alloc.quantity, exec);
      await exec.runAsync(`
        INSERT INTO inventory_transfers 
        (transfer_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, to_side_warehouse_id, quantity, transfer_type, notes, user_id)
        VALUES (?, ?, 'supplier', 'side', ?, ?, ?, 'purchase_split', ?, ?)
      `, [
        `${purchaseNumber}-${item.product_id}-V${alloc.vehicle_id}`,
        item.product_id,
        alloc.vehicle_id,
        alloc.vehicle_id,
        alloc.quantity,
        `توريد مشتريات إلى 🚐 ${alloc.vehicle_name} فاتورة ${purchaseNumber}`,
        userId || 1
      ]);
    }
  }

  if (mainQty > 0) {
    await exec.runAsync(`
      INSERT INTO inventory_transfers 
      (transfer_number, product_id, from_warehouse, to_warehouse, quantity, transfer_type, notes, user_id)
      VALUES (?, ?, 'supplier', 'main', ?, 'purchase_split', ?, ?)
    `, [`${purchaseNumber}-${item.product_id}-M`, item.product_id, mainQty, `توريد مشتريات للمقر الرئيسي فاتورة ${purchaseNumber}`, userId || 1]);
  }

  // Register serial numbers mapped directly to Main or exact Vehicle
  const hasExplicitBuckets = mainSerials.length > 0 || serialAllocBuckets.some(b => b.serials.length > 0);
  if (hasExplicitBuckets) {
    for (const s of mainSerials) {
      if (!soldSerialsSet?.has(s)) {
        await exec.runAsync(`
          INSERT INTO product_serials (product_id, serial_number, purchase_id, status, warehouse, side_warehouse_id)
          VALUES (?, ?, ?, 'in_stock', 'main', NULL)
        `, [item.product_id, s, purchaseId]);
      }
    }
    for (const bucket of serialAllocBuckets) {
      for (const s of bucket.serials) {
        if (!soldSerialsSet?.has(s)) {
          await exec.runAsync(`
            INSERT INTO product_serials (product_id, serial_number, purchase_id, status, warehouse, side_warehouse_id)
            VALUES (?, ?, ?, 'in_stock', 'side', ?)
          `, [item.product_id, s, purchaseId, bucket.resolvedVId]);
        }
      }
    }
  } else {
    const flatSerials = parseSerialsField(item.serial_numbers !== undefined ? item.serial_numbers : item.serials_text);
    let idx = 0;
    for (let m = 0; m < mainQty && idx < flatSerials.length; m++, idx++) {
      const s = flatSerials[idx];
      if (!soldSerialsSet?.has(s)) {
        await exec.runAsync(`
          INSERT INTO product_serials (product_id, serial_number, purchase_id, status, warehouse, side_warehouse_id)
          VALUES (?, ?, ?, 'in_stock', 'main', NULL)
        `, [item.product_id, s, purchaseId]);
      }
    }
    for (const bucket of serialAllocBuckets) {
      for (let q = 0; q < bucket.quantity && idx < flatSerials.length; q++, idx++) {
        const s = flatSerials[idx];
        if (!soldSerialsSet?.has(s)) {
          await exec.runAsync(`
            INSERT INTO product_serials (product_id, serial_number, purchase_id, status, warehouse, side_warehouse_id)
            VALUES (?, ?, ?, 'in_stock', 'side', ?)
          `, [item.product_id, s, purchaseId, bucket.resolvedVId]);
        }
      }
    }
    while (idx < flatSerials.length) {
      const s = flatSerials[idx++];
      if (!soldSerialsSet?.has(s)) {
        await exec.runAsync(`
          INSERT INTO product_serials (product_id, serial_number, purchase_id, status, warehouse, side_warehouse_id)
          VALUES (?, ?, ?, 'in_stock', 'main', NULL)
        `, [item.product_id, s, purchaseId]);
      }
    }
  }
}

/**
 * Safely reverts stock additions (main + per-vehicle) previously applied by a purchase invoice.
 */
async function revertPurchaseItemsStock(purchaseId, executor = null) {
  const exec = executor || db;
  const oldItems = await exec.allAsync('SELECT * FROM purchase_items WHERE purchase_id = ?', [purchaseId]);
  for (const oldIt of oldItems) {
    const oldMain = oldIt.main_quantity !== undefined && oldIt.main_quantity !== null ? Number(oldIt.main_quantity) : Number(oldIt.quantity);
    const oldSide = oldIt.side_quantity !== undefined && oldIt.side_quantity !== null ? Number(oldIt.side_quantity) : 0;

    await exec.runAsync(
      `UPDATE products SET stock_quantity = MAX(0, stock_quantity - ?) WHERE id = ?`,
      [oldMain, oldIt.product_id]
    );

    let parsedAllocs = [];
    if (oldIt.side_allocations_json) {
      try {
        const arr = JSON.parse(oldIt.side_allocations_json);
        if (Array.isArray(arr)) parsedAllocs = arr;
      } catch (e) {}
    }

    if (parsedAllocs.length > 0) {
      for (const alloc of parsedAllocs) {
        const q = Number(alloc.quantity) || 0;
        if (q > 0 && alloc.vehicle_id) {
          await exec.runAsync(
            `UPDATE side_warehouse_stock SET quantity = MAX(0, quantity - ?), updated_at = CURRENT_TIMESTAMP
             WHERE warehouse_id = ? AND product_id = ?`,
            [q, Number(alloc.vehicle_id), oldIt.product_id]
          );
        }
      }
      await syncProductSideStockTotal(exec, oldIt.product_id);
    } else if (oldSide > 0) {
      const defVId = await resolveSideVehicleId(null, exec);
      await exec.runAsync(
        `UPDATE side_warehouse_stock SET quantity = MAX(0, quantity - ?), updated_at = CURRENT_TIMESTAMP
         WHERE warehouse_id = ? AND product_id = ?`,
        [oldSide, defVId, oldIt.product_id]
      );
      await syncProductSideStockTotal(exec, oldIt.product_id);
    }
  }
}

// GET /api/purchases - List all purchase bills
router.get('/', verifyToken, requireAdminOrPermission('purchases', 'suppliers', 'reports'), async (req, res) => {
  try {
    const { supplier_id, payment_status, from_date, to_date } = req.query;
    let query = `
      SELECT p.*, s.name as supplier_name, s.company_name as supplier_company,
        (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = p.id) as items_count,
        (SELECT COUNT(*) FROM product_serials WHERE purchase_id = p.id) as serials_count
      FROM purchases p
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      WHERE 1=1
    `;
    const params = [];

    if (supplier_id) {
      query += ' AND p.supplier_id = ?';
      params.push(supplier_id);
    }
    if (payment_status && payment_status !== 'all') {
      query += ' AND p.payment_status = ?';
      params.push(payment_status);
    }
    if (from_date) {
      query += ' AND date(p.created_at) >= date(?)';
      params.push(from_date);
    }
    if (to_date) {
      query += ' AND date(p.created_at) <= date(?)';
      params.push(to_date);
    }

    query += ' ORDER BY p.id DESC';
    const purchases = await db.allAsync(query, params);
    res.json({ success: true, purchases });
  } catch (error) {
    console.error('Error fetching purchases:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب فواتير المشتريات' });
  }
});

// GET /api/purchases/:id - Get purchase details with items & serials
router.get('/:id', verifyToken, requireAdminOrPermission('purchases', 'suppliers', 'reports'), async (req, res) => {
  try {
    const { id } = req.params;
    const purchase = await db.getAsync(`
      SELECT p.*, s.name as supplier_name, s.company_name, s.phone as supplier_phone, s.address as supplier_address
      FROM purchases p
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      WHERE p.id = ?
    `, [id]);

    if (!purchase) {
      return res.status(404).json({ success: false, message: 'فاتورة الشراء غير موجودة' });
    }

    const items = await db.allAsync(`
      SELECT pi.*, pr.name as product_name, pr.code as product_code, pr.unit, pr.category, pr.has_serial
      FROM purchase_items pi
      JOIN products pr ON pi.product_id = pr.id
      WHERE pi.purchase_id = ?
    `, [id]);

    const parsedItems = items.map(it => {
      let side_allocations = [];
      if (it.side_allocations_json) {
        try {
          const arr = JSON.parse(it.side_allocations_json);
          if (Array.isArray(arr)) side_allocations = arr;
        } catch (e) {}
      }
      return { ...it, side_allocations };
    });

    const serials = await db.allAsync(`
      SELECT ps.*, pr.name as product_name, sw.name as side_vehicle_name
      FROM product_serials ps
      JOIN products pr ON ps.product_id = pr.id
      LEFT JOIN side_warehouses sw ON ps.side_warehouse_id = sw.id
      WHERE ps.purchase_id = ?
      ORDER BY ps.id ASC
    `, [id]);

    res.json({ success: true, purchase, items: parsedItems, serials });
  } catch (error) {
    console.error('Error fetching purchase details:', error);
    res.status(500).json({ success: false, message: 'فشل في استرجاع تفاصيل الفاتورة' });
  }
});

// Helper to validate unique serials
async function validatePurchaseSerials(items, excludePurchaseId = null) {
  const seenSerials = new Map(); // cleanSerial -> { itemIndex, productId, productName, warehouse }
  const allSerialsToCheck = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const pId = Number(item.product_id);
    const prod = await db.getAsync('SELECT id, name, has_serial FROM products WHERE id = ?', [pId]);
    const productName = prod ? prod.name : `الصنف #${pId}`;

    const { qty, mainQty, sideQty, mainSerials, sideAllocations } = resolvePurchaseItemAllocations(item);
    if (mainQty + sideQty !== qty) {
      return {
        valid: false,
        message: `مجموع الكميات الموزعة على المقر والمخازن الجانبية (${mainQty + sideQty}) لا يطابق إجمالي كمية البند (${qty}) للصنف (${productName})`
      };
    }

    // Collect serials for this item cleanly without cross-field duplication
    const itemSerials = [];
    for (const s of mainSerials) {
      itemSerials.push({ serial: s, warehouse: 'main' });
    }
    for (const alloc of sideAllocations) {
      for (const s of alloc.serials) {
        itemSerials.push({ serial: s, warehouse: 'side', vehicle_id: alloc.vehicle_id });
      }
    }

    const hasExplicitBuckets = mainSerials.length > 0 || sideAllocations.some(a => a.serials.length > 0);
    if (hasExplicitBuckets) {
      if (mainSerials.length !== mainQty) {
        return {
          valid: false,
          message: `عدد سرايل المقر الرئيسي (${mainSerials.length}) يجب أن يطابق الكمية المخصصة للمقر (${mainQty}) للصنف (${productName})`
        };
      }
      for (const alloc of sideAllocations) {
        if (alloc.serials.length !== alloc.quantity) {
          const vLabel = alloc.vehicle_name || (alloc.vehicle_id ? `العربية #${alloc.vehicle_id}` : 'المخزن الجانبي');
          return {
            valid: false,
            message: `عدد سرايل (${vLabel}) هو (${alloc.serials.length}) ويجب أن يطابق الكمية المخصصة لها (${alloc.quantity}) للصنف (${productName})`
          };
        }
      }
    }

    // Fallback if neither main nor side lists were provided, check serial_numbers or serials_text
    if (itemSerials.length === 0) {
      const fallbackList = parseSerialsField(item.serial_numbers !== undefined ? item.serial_numbers : item.serials_text);
      for (const s of fallbackList) {
        itemSerials.push({ serial: s, warehouse: 'main' });
      }
    }

    // If product is configured with has_serial = 1, serials are MANDATORY and must equal quantity
    if (prod && prod.has_serial) {
      if (itemSerials.length === 0) {
        return {
          valid: false,
          message: `الصنف (${productName}) مفعل به نظام السيريال، ويجب إدخال أرقام السيريال بعدد الكمية (${qty}) قطعة!`
        };
      }
      if (itemSerials.length !== qty) {
        return {
          valid: false,
          message: `عدد أرقام السيريال للصنف (${productName}) هو (${itemSerials.length}) ولا يطابق إجمالي الكمية المطلوبة (${qty}) قطعة!`
        };
      }
    }

    // Validate duplicate within the invoice (same product or across different products)
    for (const entry of itemSerials) {
      const clean = entry.serial;
      if (seenSerials.has(clean)) {
        const prev = seenSerials.get(clean);
        if (prev.itemIndex === i) {
          return {
            valid: false,
            message: `لا يمكن تكرار نفس السيريال (${clean}) أكثر من مرة في نفس البند (${productName})!`
          };
        } else {
          return {
            valid: false,
            message: `لا يمكن تكرار نفس السيريال (${clean}) بين البند رقم ${prev.itemIndex + 1} (${prev.productName}) والبند رقم ${i + 1} (${productName})! لا يمكن لنفس المنتج أو لمنتج مختلف احتواء نفس السيريال نهائياً.`
          };
        }
      }
      seenSerials.set(clean, { itemIndex: i, productId: pId, productName, warehouse: entry.warehouse });
      allSerialsToCheck.push({ serial: clean, productId: pId, productName, itemIndex: i });
    }
  }

  // Check database duplicate across entire system (regardless of product)
  if (allSerialsToCheck.length > 0) {
    for (const sObj of allSerialsToCheck) {
      let query = `
        SELECT ps.serial_number, ps.product_id, ps.status, ps.purchase_id, p.name as product_name 
        FROM product_serials ps 
        JOIN products p ON ps.product_id = p.id 
        WHERE ps.serial_number = ?
      `;
      const params = [sObj.serial];

      if (excludePurchaseId) {
        query += ' AND ps.purchase_id != ?';
        params.push(excludePurchaseId);
      }

      const existing = await db.getAsync(query, params);
      if (existing) {
        return {
          valid: false,
          message: `السيريال (${sObj.serial}) مسجل مسبقاً في النظام للصنف (${existing.product_name}) بحالة [${existing.status}] (فاتورة شراء #${existing.purchase_id || 'سابق'})، ولا يمكن استخدامه مجدداً لنفس المنتج أو لأي منتج آخر نهائياً!`
        };
      }
    }
  }

  return { valid: true };
}

// POST /api/purchases - Create new purchase invoice
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { 
      supplier_id, 
      items, // array of { product_id, quantity, unit_cost, main_quantity, side_quantity, serial_numbers?: [] }
      paid_amount, 
      payment_method = 'cash', 
      notes, 
      supplier_location_id, 
      supplier_location_name, 
      supplier_location_address 
    } = req.body;

    if (!supplier_id) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد المورد' });
    }
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'يجب إضافة صنف واحد على الأقل في الفاتورة' });
    }

    const supplierExists = await db.getAsync('SELECT id FROM suppliers WHERE id = ?', [supplier_id]);
    if (!supplierExists) {
      return res.status(404).json({ success: false, message: 'المورد غير موجود' });
    }

    // 1. Strict Serial Duplication Validation
    const serialCheck = await validatePurchaseSerials(items);
    if (!serialCheck.valid) {
      return res.status(400).json({ success: false, message: serialCheck.message });
    }

    // Auto-generate unique purchase number
    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const purchaseNumber = `PUR-${dateStr}-${randNum}`;

    // 2. Validate quantities, costs, allocations & calculate totals
    let totalAmount = 0;
    for (const item of items) {
      const qty = Number(item.quantity);
      const cost = Number(item.unit_cost);
      if (!Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ success: false, message: 'كمية كل صنف يجب أن تكون عدداً صحيحاً موجباً' });
      }
      if (!Number.isFinite(cost) || cost < 0) {
        return res.status(400).json({ success: false, message: 'تكلفة الوحدة لا يمكن أن تكون سالبة' });
      }
      const { mainQty, sideQty } = resolvePurchaseItemAllocations(item);
      if (mainQty + sideQty !== qty) {
        return res.status(400).json({ success: false, message: `مجموع توزيع المخازن (${mainQty + sideQty}) يجب أن يساوي كمية الصنف (${qty})` });
      }

      const rawCost = qty * cost;
      const dType = item.discount_type === 'percent' ? 'percent' : 'fixed';
      let dAmount = 0;
      let dPercent = 0;
      if (dType === 'percent') {
        dPercent = Number(item.discount_percent || item.discount || 0);
        if (!Number.isFinite(dPercent) || dPercent < 0 || dPercent > 100) {
          return res.status(400).json({ success: false, message: 'نسبة الخصم غير صالحة' });
        }
        dAmount = Math.round(((rawCost * dPercent) / 100) * 100) / 100;
      } else {
        dAmount = Number(item.discount_amount !== undefined ? item.discount_amount : (item.discount || 0));
        if (!Number.isFinite(dAmount) || dAmount < 0) {
          return res.status(400).json({ success: false, message: 'مبلغ الخصم غير صالح' });
        }
        dPercent = rawCost > 0 ? Math.round(((dAmount / rawCost) * 100) * 100) / 100 : 0;
      }
      dAmount = Math.min(rawCost, Math.max(0, dAmount));
      const totalCost = Math.max(0, rawCost - dAmount);
      totalAmount += totalCost;
      item._computedTotalCost = totalCost;
      item._computedDiscountAmount = dAmount;
      item._computedDiscountPercent = dPercent;
      item._computedDiscountType = dType;
    }

    const rawPaid = Number(paid_amount || 0);
    if (!Number.isFinite(rawPaid) || rawPaid < 0) {
      return res.status(400).json({ success: false, message: 'المبلغ المدفوع غير صالح' });
    }
    const paid = Math.min(totalAmount, rawPaid);
    const remaining = Math.max(0, totalAmount - paid);
    const paymentStatus = remaining === 0 ? 'paid' : (paid > 0 ? 'partial' : 'unpaid');

    // Resolve supplier location
    let resSuppLocId = supplier_location_id ? Number(supplier_location_id) : null;
    let resSuppLocName = supplier_location_name || null;
    let resSuppLocAddress = supplier_location_address || null;

    if (resSuppLocId) {
      const sLoc = await db.getAsync('SELECT * FROM supplier_locations WHERE id = ?', [resSuppLocId]);
      if (sLoc) {
        resSuppLocName = resSuppLocName || sLoc.name;
        resSuppLocAddress = resSuppLocAddress || sLoc.address;
      }
    } else if (supplier_id) {
      const defSLoc = await db.getAsync('SELECT * FROM supplier_locations WHERE supplier_id = ? AND is_default = 1', [supplier_id]);
      if (defSLoc) {
        resSuppLocId = defSLoc.id;
        resSuppLocName = defSLoc.name;
        resSuppLocAddress = defSLoc.address;
      }
    }

    const purchaseId = await db.runInTransaction(async (tx) => {
      const purResult = await tx.runAsync(`
        INSERT INTO purchases (
          purchase_number, supplier_id, total_amount, paid_amount, 
          remaining_amount, payment_method, payment_status, notes,
          supplier_location_id, supplier_location_name, supplier_location_address
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [purchaseNumber, supplier_id, totalAmount, paid, remaining, payment_method, paymentStatus, notes || '', resSuppLocId, resSuppLocName, resSuppLocAddress]);

      const newPurchaseId = purResult.lastID;

      for (const item of items) {
        await applyPurchaseItemStockAndSerials({
          item,
          purchaseId: newPurchaseId,
          purchaseNumber,
          userId: req.user.id,
          cost: Number(item.unit_cost) || 0,
          soldSerialsSet: null,
          executor: tx
        });
      }

      if (remaining > 0) {
        await tx.runAsync(`UPDATE suppliers SET balance = balance + ? WHERE id = ?`, [remaining, supplier_id]);
      }

      if (paid > 0) {
        await tx.runAsync(`
          INSERT INTO supplier_payments (supplier_id, purchase_id, amount, payment_method, notes)
          VALUES (?, ?, ?, ?, 'دفعة سداد عند الشراء')
        `, [supplier_id, newPurchaseId, paid, payment_method]);
      }

      return newPurchaseId;
    });

    res.json({
      success: true,
      message: 'تم تسجيل فاتورة الشراء وتحديث المخزون ورصيد المورد بنجاح',
      purchase_id: purchaseId,
      purchase_number: purchaseNumber,
      total_amount: totalAmount,
      remaining_amount: remaining
    });
  } catch (error) {
    console.error('Error creating purchase:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'فشل في حفظ فاتورة الشراء' });
  }
});

// PUT /api/purchases/:id - Edit existing purchase bill (Admin only or action token)
router.put('/:id', verifyToken, requireAdminOrPermission('purchases'), requirePurchaseAction, async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      supplier_id, 
      items, 
      paid_amount, 
      payment_method = 'cash', 
      notes 
    } = req.body;

    const existingPurchase = await db.getAsync('SELECT * FROM purchases WHERE id = ?', [id]);
    if (!existingPurchase) {
      return res.status(404).json({ success: false, message: 'فاتورة الشراء غير موجودة' });
    }

    if (!supplier_id) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد المورد' });
    }
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'يجب إضافة صنف واحد على الأقل في الفاتورة' });
    }

    // 1. Validate serials (ignoring this purchase's current serials during uniqueness check)
    const serialCheck = await validatePurchaseSerials(items, id);
    if (!serialCheck.valid) {
      return res.status(400).json({ success: false, message: serialCheck.message });
    }

    // 1b. Validate numeric quantities, costs, allocations and discounts before mutating anything
    let totalAmount = 0;
    for (const item of items) {
      const qty = Number(item.quantity);
      const cost = Number(item.unit_cost);
      if (!Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ success: false, message: 'كمية كل صنف يجب أن تكون عدداً صحيحاً موجباً' });
      }
      if (!Number.isFinite(cost) || cost < 0) {
        return res.status(400).json({ success: false, message: 'تكلفة الوحدة لا يمكن أن تكون سالبة' });
      }
      const { mainQty, sideQty } = resolvePurchaseItemAllocations(item);
      if (mainQty + sideQty !== qty) {
        return res.status(400).json({ success: false, message: `مجموع توزيع المخازن (${mainQty + sideQty}) يجب أن يساوي كمية الصنف (${qty})` });
      }
      const rawCost = qty * cost;
      const dType = item.discount_type === 'percent' ? 'percent' : 'fixed';
      let dAmount = 0;
      let dPercent = 0;
      if (dType === 'percent') {
        dPercent = Number(item.discount_percent || item.discount || 0);
        if (!Number.isFinite(dPercent) || dPercent < 0 || dPercent > 100) {
          return res.status(400).json({ success: false, message: 'نسبة الخصم غير صالحة' });
        }
        dAmount = Math.round(((rawCost * dPercent) / 100) * 100) / 100;
      } else {
        dAmount = Number(item.discount_amount !== undefined ? item.discount_amount : (item.discount || 0));
        if (!Number.isFinite(dAmount) || dAmount < 0) {
          return res.status(400).json({ success: false, message: 'مبلغ الخصم غير صالح' });
        }
        dPercent = rawCost > 0 ? Math.round(((dAmount / rawCost) * 100) * 100) / 100 : 0;
      }
      dAmount = Math.min(rawCost, Math.max(0, dAmount));
      const totalCost = Math.max(0, rawCost - dAmount);
      totalAmount += totalCost;
      item._computedTotalCost = totalCost;
      item._computedDiscountAmount = dAmount;
      item._computedDiscountPercent = dPercent;
      item._computedDiscountType = dType;
    }

    const rawPaid = Number(paid_amount || 0);
    if (!Number.isFinite(rawPaid) || rawPaid < 0) {
      return res.status(400).json({ success: false, message: 'المبلغ المدفوع غير صالح' });
    }
    const paid = Math.min(totalAmount, rawPaid);
    const remaining = Math.max(0, totalAmount - paid);
    const paymentStatus = remaining === 0 ? 'paid' : (paid > 0 ? 'partial' : 'unpaid');

    // 2. Check if any previously recorded serial for this purchase is no longer freely in_stock
    const oldSerials = await db.allAsync('SELECT * FROM product_serials WHERE purchase_id = ?', [id]);
    const nonInStockSerials = oldSerials.filter(s => s.status !== 'in_stock');
    const lockedSerialsSet = new Set(nonInStockSerials.map(s => s.serial_number));
    if (nonInStockSerials.length > 0) {
      const newSerialsSet = new Set();
      items.forEach(it => {
        const { mainSerials, sideAllocations } = resolvePurchaseItemAllocations(it);
        mainSerials.forEach(s => newSerialsSet.add(s));
        sideAllocations.forEach(a => a.serials.forEach(s => newSerialsSet.add(s)));
        parseSerialsField(it.serial_numbers !== undefined ? it.serial_numbers : it.serials_text).forEach(s => newSerialsSet.add(s));
      });

      for (const lockedS of nonInStockSerials) {
        if (!newSerialsSet.has(lockedS.serial_number)) {
          return res.status(400).json({
            success: false,
            message: `لا يمكن حذف السيريال (${lockedS.serial_number}) لأنه لم يعد متاحاً بالمخزن (${lockedS.status})!`
          });
        }
      }
    }

    await db.runInTransaction(async (tx) => {
      await revertPurchaseItemsStock(id, tx);

      await tx.runAsync(`
        DELETE FROM product_serials 
        WHERE purchase_id = ? AND status = 'in_stock'
      `, [id]);

      if (existingPurchase.remaining_amount > 0) {
        await tx.runAsync(`
          UPDATE suppliers SET balance = MAX(0, balance - ?) WHERE id = ?
        `, [existingPurchase.remaining_amount, existingPurchase.supplier_id]);
      }

      await tx.runAsync('DELETE FROM purchase_items WHERE purchase_id = ?', [id]);

      await tx.runAsync(`
        UPDATE purchases 
        SET supplier_id = ?, total_amount = ?, paid_amount = ?, remaining_amount = ?,
            payment_method = ?, payment_status = ?, notes = ?
        WHERE id = ?
      `, [supplier_id, totalAmount, paid, remaining, payment_method, paymentStatus, notes || '', id]);

      for (const item of items) {
        await applyPurchaseItemStockAndSerials({
          item,
          purchaseId: id,
          purchaseNumber: existingPurchase.purchase_number || `PUR-${id}`,
          userId: req.user.id,
          cost: Number(item.unit_cost) || 0,
          soldSerialsSet: lockedSerialsSet,
          executor: tx
        });
      }

      if (remaining > 0) {
        await tx.runAsync(`UPDATE suppliers SET balance = balance + ? WHERE id = ?`, [remaining, supplier_id]);
      }

      await tx.runAsync('DELETE FROM supplier_payments WHERE purchase_id = ?', [id]);
      if (paid > 0) {
        await tx.runAsync(`
          INSERT INTO supplier_payments (supplier_id, purchase_id, amount, payment_method, notes)
          VALUES (?, ?, ?, ?, 'دفعة سداد عند تعديل الفاتورة')
        `, [supplier_id, id, paid, payment_method]);
      }
    });

    res.json({
      success: true,
      message: 'تم تعديل فاتورة الشراء وتحديث المخزون وحساب المورد بنجاح',
      purchase_id: id,
      total_amount: totalAmount,
      remaining_amount: remaining
    });
  } catch (error) {
    console.error('Error updating purchase:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'فشل في تعديل فاتورة الشراء' });
  }
});

// DELETE /api/purchases/:id - Delete purchase bill and revert inventory & supplier balance (Guarded)
router.delete('/:id', verifyToken, requireAdminOrPermission('purchases'), requirePurchaseAction, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await db.getAsync('SELECT * FROM purchases WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'فاتورة الشراء غير موجودة' });
    }

    // 1. Check if any serial associated with this purchase is no longer in_stock (sold, with_rep, returned, etc.)
    const lockedSerials = await db.allAsync(`
      SELECT * FROM product_serials 
      WHERE purchase_id = ? AND status != 'in_stock'
    `, [id]);

    if (lockedSerials.length > 0) {
      return res.status(400).json({
        success: false,
        message: `لا يمكن حذف فاتورة الشراء (${existing.purchase_number}) لأن هناك سيريالات تابعة لها (${lockedSerials.map(s => s.serial_number).join(', ')}) خرجت من المخزن (${lockedSerials[0].status})!`
      });
    }

    await db.runInTransaction(async (tx) => {
      await revertPurchaseItemsStock(id, tx);

      await tx.runAsync(`
        DELETE FROM product_serials 
        WHERE purchase_id = ? AND status = 'in_stock'
      `, [id]);

      if (existing.remaining_amount > 0) {
        await tx.runAsync(`
          UPDATE suppliers 
          SET balance = MAX(0, balance - ?) 
          WHERE id = ?
        `, [existing.remaining_amount, existing.supplier_id]);
      }

      await tx.runAsync('DELETE FROM supplier_payments WHERE purchase_id = ?', [id]);
      await tx.runAsync('DELETE FROM purchase_items WHERE purchase_id = ?', [id]);
      await tx.runAsync('DELETE FROM purchases WHERE id = ?', [id]);
    });

    res.json({
      success: true,
      message: `تم حذف فاتورة الشراء (${existing.purchase_number}) واسترجاع أرصدة المخازن وحساب المورد بنجاح`
    });
  } catch (error) {
    console.error('Error deleting purchase:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'فشل في حذف فاتورة الشراء' });
  }
});

// GET /api/purchases/serials/lookup/:serial - Check serial status & info
router.get('/serials/lookup/:serial', verifyToken, requireAdminOrPermission('purchases', 'sales', 'work-plan', 'side-warehouse', 'purchase-returns', 'returns', 'products'), async (req, res) => {
  try {
    const { serial } = req.params;
    const canViewCost = req.user.role === 'admin' || (Array.isArray(req.user.permissions) && (req.user.permissions.includes('purchases') || req.user.permissions.includes('purchase-returns') || req.user.permissions.includes('products')));
    const serialInfo = await db.getAsync(`
      SELECT ps.*, pr.name as product_name, pr.code as product_code, pr.unit_price,
        ${canViewCost ? 'pr.purchase_price,' : ''}
        p.purchase_number, p.created_at as purchase_date
        ${canViewCost ? ', s.name as supplier_name' : ''}
      FROM product_serials ps
      JOIN products pr ON ps.product_id = pr.id
      LEFT JOIN purchases p ON ps.purchase_id = p.id
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      WHERE ps.serial_number = ?
    `, [serial.trim()]);

    if (!serialInfo) {
      return res.status(404).json({ success: false, message: 'السيريال غير مسجل في المخزون' });
    }

    res.json({ success: true, serial: serialInfo });
  } catch (error) {
    console.error('Error looking up serial:', error);
    res.status(500).json({ success: false, message: 'فشل في فحص السيريال' });
  }
});

// GET /api/purchases/serials/in-stock/:productId - List available in-stock serials
router.get('/serials/in-stock/:productId', verifyToken, requireAdminOrPermission('purchases', 'sales', 'work-plan', 'side-warehouse', 'purchase-returns', 'returns', 'products', 'inventory-audit'), async (req, res) => {
  try {
    const { productId } = req.params;
    const { warehouse, side_warehouse_id } = req.query; // optional 'main' | 'side', optional vehicle id

    let query = `
      SELECT serial_number, warehouse, side_warehouse_id, created_at
      FROM product_serials
      WHERE product_id = ? AND status = 'in_stock'
    `;
    const params = [productId];

    if (warehouse) {
      if (warehouse === 'main') {
        query += " AND (warehouse = 'main' OR warehouse IS NULL)";
      } else {
        query += " AND warehouse = ?";
        params.push(warehouse);
        if (warehouse === 'side' && side_warehouse_id && side_warehouse_id !== 'all') {
          query += " AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)";
          params.push(Number(side_warehouse_id));
        }
      }
    }

    query += ' ORDER BY id ASC';
    const serials = await db.allAsync(query, params);

    res.json({ success: true, serials: serials.map(s => s.serial_number), fullList: serials });
  } catch (error) {
    console.error('Error fetching in-stock serials:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب السريالات المتاحة' });
  }
});

// POST /api/purchases/serials/check-availability - Bulk check serial uniqueness & db status
router.post('/serials/check-availability', verifyToken, requireAdminOrPermission('purchases'), async (req, res) => {
  try {
    const { serials, exclude_purchase_id } = req.body;
    if (!Array.isArray(serials)) {
      return res.status(400).json({ success: false, message: 'قائمة السرايل غير صحيحة' });
    }

    const cleanSerials = serials.map(s => String(s).trim()).filter(Boolean);
    const duplicatesInPayload = [];
    const seen = new Set();

    for (const s of cleanSerials) {
      if (seen.has(s)) {
        duplicatesInPayload.push(s);
      }
      seen.add(s);
    }

    const existingInDb = [];
    const available = [];

    for (const s of Array.from(seen)) {
      let query = `
        SELECT ps.serial_number, ps.product_id, ps.status, ps.purchase_id, ps.warehouse,
               p.name as product_name, p.code as product_code
        FROM product_serials ps
        JOIN products p ON ps.product_id = p.id
        WHERE ps.serial_number = ?
      `;
      const params = [s];
      if (exclude_purchase_id) {
        query += ' AND ps.purchase_id != ?';
        params.push(exclude_purchase_id);
      }

      const rec = await db.getAsync(query, params);
      if (rec) {
        existingInDb.push({
          serial: s,
          product_id: rec.product_id,
          product_name: rec.product_name,
          product_code: rec.product_code,
          status: rec.status,
          warehouse: rec.warehouse,
          purchase_id: rec.purchase_id
        });
      } else {
        available.push(s);
      }
    }

    res.json({
      success: true,
      duplicates_in_payload: duplicatesInPayload,
      existing_in_db: existingInDb,
      available
    });
  } catch (error) {
    console.error('Error checking serials availability:', error);
    res.status(500).json({ success: false, message: 'فشل في فحص السريالات' });
  }
});

module.exports = router;

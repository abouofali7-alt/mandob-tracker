const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { safeErrorMessage } = require('../utils/securityHelpers');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');
const {
  resolveSideVehicleId,
  getVehicleProductQty,
  adjustVehicleProductStock,
  computeVehicleStockShortages
} = require('../utils/vehicleStock');

// Helper: Compute unmistakable direction & source/destination labels for transfer logs and stock requests
function enrichTransferRoute(row) {
  const fromWh = row.from_warehouse;
  const toWh = row.to_warehouse;
  const fromLabel =
    fromWh === 'main' ? 'المقر الرئيسي' :
    fromWh === 'side' ? (row.side_vehicle_name || row.from_vehicle_name || 'المخزن الجانبي') :
    fromWh === 'supplier' ? 'المورد' :
    fromWh === 'adjustment' ? 'تسوية جرد' : (fromWh || '-');

  const toLabel =
    toWh === 'main' ? 'المقر الرئيسي' :
    toWh === 'side' ? (row.to_side_vehicle_name || row.to_vehicle_name || (fromWh !== 'side' ? (row.side_vehicle_name || row.from_vehicle_name) : null) || 'المخزن الجانبي') :
    toWh === 'adjustment' ? 'تسوية جرد' : (toWh || '-');

  let directionType = 'other';
  let directionLabel = `من ${fromLabel} إلى ${toLabel}`;
  if (fromWh === 'main' && toWh === 'side') {
    directionType = 'outgoing_to_side';
    directionLabel = `رايح / صرف من المقر الرئيسي إلى ${toLabel}`;
  } else if (fromWh === 'side' && toWh === 'main') {
    directionType = 'incoming_to_main';
    directionLabel = `جاي / وارد من ${fromLabel} إلى المقر الرئيسي`;
  } else if (fromWh === 'side' && toWh === 'side') {
    directionType = 'between_vehicles';
    directionLabel = `تحويل بين العربيات (من ${fromLabel} إلى ${toLabel})`;
  } else if (fromWh === 'supplier') {
    directionType = 'supplier_in';
    directionLabel = `توريد مشتريات إلى ${toLabel}`;
  }

  return {
    ...row,
    from_label: fromLabel,
    to_label: toLabel,
    direction_type: directionType,
    direction_label: directionLabel
  };
}

// Helper: Fetch all vehicles with stock stats
async function getVehiclesWithStats() {
  const vehicles = await db.allAsync(`
    SELECT sw.*,
      COUNT(CASE WHEN sws.quantity > 0 THEN 1 END) as total_items,
      COALESCE(SUM(CASE WHEN sws.quantity > 0 THEN sws.quantity ELSE 0 END), 0) as total_pieces,
      COALESCE(SUM(CASE WHEN sws.quantity > 0 THEN sws.quantity * COALESCE(p.purchase_price, 0) ELSE 0 END), 0) as total_cost_value,
      COALESCE(SUM(CASE WHEN sws.quantity > 0 THEN sws.quantity * COALESCE(p.unit_price, 0) ELSE 0 END), 0) as total_sales_value
    FROM side_warehouses sw
    LEFT JOIN side_warehouse_stock sws ON sws.warehouse_id = sw.id
    LEFT JOIN products p ON sws.product_id = p.id
    GROUP BY sw.id
    ORDER BY sw.is_active DESC, sw.id ASC
  `);
  return vehicles;
}

// =============================================================
// VEHICLES (عربيات المخزن الجانبي) CRUD
// =============================================================

// GET /api/warehouse/vehicles
router.get('/vehicles', verifyToken, async (req, res) => {
  try {
    const vehicles = await getVehiclesWithStats();
    res.json({ success: true, vehicles });
  } catch (err) {
    console.error('Error fetching side vehicles:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب قائمة عربيات المخزن الجانبي' });
  }
});

// POST /api/warehouse/vehicles (Admin only)
router.post('/vehicles', verifyToken, requireAdmin, async (req, res) => {
  const { name, plate_number = '', driver_name = '', notes = '' } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: 'اسم العربية / المخزن الجانبي مطلوب' });
  }
  try {
    const ins = await db.runAsync(
      `INSERT INTO side_warehouses (name, plate_number, driver_name, notes, is_active) VALUES (?, ?, ?, ?, 1)`,
      [name.trim(), String(plate_number || '').trim(), String(driver_name || '').trim(), String(notes || '').trim()]
    );
    const created = await db.getAsync('SELECT * FROM side_warehouses WHERE id = ?', [ins.lastID]);
    res.status(201).json({ success: true, message: 'تمت إضافة العربية كمخزن جانبي بنجاح', vehicle: created });
  } catch (err) {
    console.error('Error creating side vehicle:', err);
    res.status(500).json({ success: false, message: 'خطأ في إضافة العربية: ' + err.message });
  }
});

// PUT /api/warehouse/vehicles/:id (Admin only)
router.put('/vehicles/:id', verifyToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, plate_number, driver_name, notes, is_active } = req.body;
  try {
    const existing = await db.getAsync('SELECT * FROM side_warehouses WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'العربية غير موجودة' });
    }
    const nextName = name !== undefined ? String(name).trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ success: false, message: 'اسم العربية مطلوب' });
    }
    await db.runAsync(
      `UPDATE side_warehouses SET name = ?, plate_number = ?, driver_name = ?, notes = ?, is_active = ? WHERE id = ?`,
      [
        nextName,
        plate_number !== undefined ? String(plate_number).trim() : existing.plate_number,
        driver_name !== undefined ? String(driver_name).trim() : existing.driver_name,
        notes !== undefined ? String(notes).trim() : existing.notes,
        is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
        id
      ]
    );
    const updated = await db.getAsync('SELECT * FROM side_warehouses WHERE id = ?', [id]);
    res.json({ success: true, message: 'تم تحديث بيانات العربية بنجاح', vehicle: updated });
  } catch (err) {
    console.error('Error updating side vehicle:', err);
    res.status(500).json({ success: false, message: 'خطأ في تحديث بيانات العربية: ' + err.message });
  }
});

// DELETE /api/warehouse/vehicles/:id (Admin only)
router.delete('/vehicles/:id', verifyToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const existing = await db.getAsync('SELECT * FROM side_warehouses WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'العربية غير موجودة' });
    }
    const countAll = await db.getAsync('SELECT COUNT(*) as cnt FROM side_warehouses');
    if ((countAll?.cnt || 0) <= 1) {
      return res.status(400).json({ success: false, message: 'يجب الإبقاء على عربية مخزن واحدة على الأقل في النظام' });
    }
    const stockSum = await db.getAsync(
      'SELECT COALESCE(SUM(quantity), 0) as qty FROM side_warehouse_stock WHERE warehouse_id = ?',
      [id]
    );
    if ((stockSum?.qty || 0) > 0) {
      return res.status(400).json({
        success: false,
        message: `لا يمكن حذف العربية لأنها تحتوي على (${stockSum.qty}) قطعة. قم بتحويل البضاعة أولاً للمقر الرئيسي أو لعربية أخرى.`
      });
    }
    await db.runAsync('DELETE FROM side_warehouse_stock WHERE warehouse_id = ?', [id]);
    await db.runAsync('DELETE FROM side_warehouses WHERE id = ?', [id]);
    res.json({ success: true, message: 'تم حذف العربية بنجاح' });
  } catch (err) {
    console.error('Error deleting side vehicle:', err);
    res.status(500).json({ success: false, message: 'خطأ في حذف العربية: ' + err.message });
  }
});

// GET /api/warehouse/side - Get side warehouse (all vehicles or specific ?vehicle_id=) products & stats
router.get('/side', verifyToken, async (req, res) => {
  try {
    const vehicleIdParam = req.query.vehicle_id;
    const selectedVehicleId = (vehicleIdParam && vehicleIdParam !== 'all') ? Number(vehicleIdParam) : null;

    const vehicles = await getVehiclesWithStats();

    const products = await db.allAsync(`
      SELECT p.*,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = p.id AND status = 'in_stock' AND warehouse = 'side') as side_serials_count,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = p.id AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)) as main_serials_count
      FROM products p
      WHERE p.item_type = 'product'
      ORDER BY p.side_stock_quantity DESC, p.name ASC
    `);

    const allVehicleStocks = await db.allAsync(`
      SELECT sws.warehouse_id, sws.product_id, sws.quantity, sw.name as vehicle_name, sw.plate_number
      FROM side_warehouse_stock sws
      JOIN side_warehouses sw ON sws.warehouse_id = sw.id
      WHERE sws.quantity > 0
    `);

    const vehicleStocksByProduct = {};
    for (const row of allVehicleStocks) {
      if (!vehicleStocksByProduct[row.product_id]) vehicleStocksByProduct[row.product_id] = [];
      vehicleStocksByProduct[row.product_id].push(row);
    }

    let serialCountsByProduct = {};
    if (selectedVehicleId) {
      const sRows = await db.allAsync(
        `SELECT product_id, COUNT(*) as cnt FROM product_serials
         WHERE status = 'in_stock' AND warehouse = 'side' AND side_warehouse_id = ?
         GROUP BY product_id`,
        [selectedVehicleId]
      );
      sRows.forEach(r => { serialCountsByProduct[r.product_id] = Number(r.cnt) || 0; });
    }

    // Attach per-vehicle stock & compute KPIs scoped to selectedVehicleId (or all vehicles)
    let totalItems = 0;
    let totalPieces = 0;
    let totalCostValue = 0;
    let totalSalesValue = 0;
    let lowStockAlertsCount = 0;

    const enrichedProducts = products.map(p => {
      const breakdown = vehicleStocksByProduct[p.id] || [];
      const totalAllVehiclesQty = Number(p.side_stock_quantity) || 0;
      const scopedQty = selectedVehicleId
        ? Number((breakdown.find(b => Number(b.warehouse_id) === selectedVehicleId) || {}).quantity || 0)
        : totalAllVehiclesQty;

      const mainQty = Number(p.stock_quantity) || 0;
      const minStock = Number(p.min_stock) || 5;

      if (scopedQty > 0) {
        totalItems++;
        totalPieces += scopedQty;
        totalCostValue += scopedQty * (Number(p.purchase_price) || 0);
        totalSalesValue += scopedQty * (Number(p.unit_price) || 0);
      }
      if (mainQty <= minStock && totalAllVehiclesQty > 0) {
        lowStockAlertsCount++;
      }

      return {
        ...p,
        vehicle_stock_quantity: scopedQty,
        vehicle_serials_count: selectedVehicleId ? (serialCountsByProduct[p.id] || 0) : (Number(p.side_serials_count) || 0),
        vehicle_breakdown: breakdown
      };
    });

    res.json({
      success: true,
      vehicles,
      selected_vehicle_id: selectedVehicleId || 'all',
      products: enrichedProducts,
      kpis: {
        totalItems,
        totalPieces,
        totalCostValue,
        totalSalesValue,
        lowStockAlertsCount
      }
    });
  } catch (err) {
    console.error('Error fetching side warehouse data:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المخزن الجانبي' });
  }
});

// GET /api/warehouse/low-stock-alerts - Get products low in main branch but available in side warehouse
router.get('/low-stock-alerts', verifyToken, async (req, res) => {
  try {
    const alerts = await db.allAsync(`
      SELECT p.*,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = p.id AND status = 'in_stock' AND warehouse = 'side') as side_serials_count
      FROM products p
      WHERE p.item_type = 'product' 
        AND p.stock_quantity <= COALESCE(p.min_stock, 5)
        AND p.side_stock_quantity > 0
      ORDER BY (p.stock_quantity - COALESCE(p.min_stock, 5)) ASC
    `);

    const formatted = alerts.map(p => ({
      ...p,
      suggested_transfer: Math.min(
        p.side_stock_quantity,
        Math.max(1, (p.min_stock * 2) - p.stock_quantity)
      )
    }));

    res.json({ success: true, alerts: formatted });
  } catch (err) {
    console.error('Error fetching low stock alerts:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب تنبيهات المخزون' });
  }
});

// Shared helper: move stock & serials between Main <-> Side Vehicle or Vehicle <-> Vehicle
async function executeStockMove({
  product,
  fromWarehouse,
  toWarehouse,
  fromVehicleId = null,
  toVehicleId = null,
  qty,
  serialNumbers = null,
  executor = null
}) {
  const exec = executor || db;
  if (fromWarehouse === 'main' && toWarehouse === 'side') {
    const targetVId = await resolveSideVehicleId(toVehicleId, exec);
    const upd = await exec.runAsync(
      'UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?',
      [qty, product.id, qty]
    );
    if (!upd || upd.changes !== 1) {
      const err = new Error(`الرصيد المتاح في المقر الرئيسي للصنف (${product.name}) غير كافٍ للكمية المطلوبة (${qty})`);
      err.status = 400;
      throw err;
    }
    await adjustVehicleProductStock(targetVId, product.id, qty, exec);

    if (product.has_serial) {
      if (serialNumbers && Array.isArray(serialNumbers) && serialNumbers.length > 0) {
        if (serialNumbers.length !== qty) {
          const err = new Error(`عدد السيريالات المحددة (${serialNumbers.length}) يجب أن يطابق الكمية المنقولة (${qty})`);
          err.status = 400;
          throw err;
        }
        const seen = new Set();
        for (const s of serialNumbers) {
          const cleanSn = String(s).trim();
          if (!cleanSn || seen.has(cleanSn)) {
            const err = new Error(`السيريال (${cleanSn}) غير صالح أو مكرر`);
            err.status = 400;
            throw err;
          }
          seen.add(cleanSn);
          const sUpd = await exec.runAsync(
            `UPDATE product_serials SET warehouse = 'side', side_warehouse_id = ?
             WHERE product_id = ? AND serial_number = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)`,
            [targetVId, product.id, cleanSn]
          );
          if (!sUpd || sUpd.changes !== 1) {
            const err = new Error(`السيريال (${cleanSn}) غير متاح في المقر الرئيسي`);
            err.status = 409;
            throw err;
          }
        }
      } else {
        const availableSerials = await exec.allAsync(
          `SELECT id FROM product_serials WHERE product_id = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL) LIMIT ?`,
          [product.id, qty]
        );
        for (const s of availableSerials) {
          await exec.runAsync(`UPDATE product_serials SET warehouse = 'side', side_warehouse_id = ? WHERE id = ?`, [targetVId, s.id]);
        }
      }
    }
    return { fromVehicleId: null, toVehicleId: targetVId };
  }

  if (fromWarehouse === 'side' && toWarehouse === 'main') {
    const srcVId = await resolveSideVehicleId(fromVehicleId, exec);
    await adjustVehicleProductStock(srcVId, product.id, -qty, exec);
    await exec.runAsync('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?', [qty, product.id]);

    if (product.has_serial) {
      if (serialNumbers && Array.isArray(serialNumbers) && serialNumbers.length > 0) {
        if (serialNumbers.length !== qty) {
          const err = new Error(`عدد السيريالات المحددة (${serialNumbers.length}) يجب أن يطابق الكمية المنقولة (${qty})`);
          err.status = 400;
          throw err;
        }
        const seen = new Set();
        for (const s of serialNumbers) {
          const cleanSn = String(s).trim();
          if (!cleanSn || seen.has(cleanSn)) {
            const err = new Error(`السيريال (${cleanSn}) غير صالح أو مكرر`);
            err.status = 400;
            throw err;
          }
          seen.add(cleanSn);
          const sUpd = await exec.runAsync(
            `UPDATE product_serials SET warehouse = 'main', side_warehouse_id = NULL
             WHERE product_id = ? AND serial_number = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)`,
            [product.id, cleanSn, srcVId]
          );
          if (!sUpd || sUpd.changes !== 1) {
            const err = new Error(`السيريال (${cleanSn}) غير متاح في المخزن الجانبي المحدد`);
            err.status = 409;
            throw err;
          }
        }
      } else {
        const availableSerials = await exec.allAsync(
          `SELECT id FROM product_serials WHERE product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL) LIMIT ?`,
          [product.id, srcVId, qty]
        );
        for (const s of availableSerials) {
          await exec.runAsync(`UPDATE product_serials SET warehouse = 'main', side_warehouse_id = NULL WHERE id = ?`, [s.id]);
        }
      }
    }
    return { fromVehicleId: srcVId, toVehicleId: null };
  }

  if (fromWarehouse === 'side' && toWarehouse === 'side') {
    const srcVId = await resolveSideVehicleId(fromVehicleId, exec);
    const dstVId = await resolveSideVehicleId(toVehicleId, exec);
    if (srcVId === dstVId) {
      const err = new Error('يجب أن تكون العربية المحول منها مختلفة عن العربية المستلمة');
      err.status = 400;
      throw err;
    }
    await adjustVehicleProductStock(srcVId, product.id, -qty, exec);
    await adjustVehicleProductStock(dstVId, product.id, qty, exec);

    if (product.has_serial) {
      if (serialNumbers && Array.isArray(serialNumbers) && serialNumbers.length > 0) {
        if (serialNumbers.length !== qty) {
          const err = new Error(`عدد السيريالات المحددة (${serialNumbers.length}) يجب أن يطابق الكمية المنقولة (${qty})`);
          err.status = 400;
          throw err;
        }
        const seen = new Set();
        for (const s of serialNumbers) {
          const cleanSn = String(s).trim();
          if (!cleanSn || seen.has(cleanSn)) {
            const err = new Error(`السيريال (${cleanSn}) غير صالح أو مكرر`);
            err.status = 400;
            throw err;
          }
          seen.add(cleanSn);
          const sUpd = await exec.runAsync(
            `UPDATE product_serials SET warehouse = 'side', side_warehouse_id = ?
             WHERE product_id = ? AND serial_number = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)`,
            [dstVId, product.id, cleanSn, srcVId]
          );
          if (!sUpd || sUpd.changes !== 1) {
            const err = new Error(`السيريال (${cleanSn}) غير متاح في العربية المحول منها`);
            err.status = 409;
            throw err;
          }
        }
      } else {
        const availableSerials = await exec.allAsync(
          `SELECT id FROM product_serials WHERE product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL) LIMIT ?`,
          [product.id, srcVId, qty]
        );
        for (const s of availableSerials) {
          await exec.runAsync(`UPDATE product_serials SET warehouse = 'side', side_warehouse_id = ? WHERE id = ?`, [dstVId, s.id]);
        }
      }
    }
    return { fromVehicleId: srcVId, toVehicleId: dstVId };
  }

  const err = new Error('مسار التحويل غير صالح');
  err.status = 400;
  throw err;
}

// POST /api/warehouse/transfer - Transfer stock between Main Warehouse & Side Vehicles (Admin only)
router.post('/transfer', verifyToken, requireAdmin, async (req, res) => {
  const {
    product_id,
    from_warehouse,
    to_warehouse,
    side_warehouse_id = null,
    to_side_warehouse_id = null,
    quantity,
    notes,
    serial_numbers
  } = req.body;

  const qty = Number(quantity);
  if (!product_id || !['main', 'side'].includes(from_warehouse) || !['main', 'side'].includes(to_warehouse) || !Number.isInteger(qty) || qty <= 0) {
    return res.status(400).json({ success: false, message: 'يرجى استكمال جميع بيانات التحويل المطلوبة وتحديد كمية صحيحة أكبر من صفر' });
  }

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const fromVId = from_warehouse === 'side' ? await resolveSideVehicleId(side_warehouse_id) : null;
    const toVId = to_warehouse === 'side'
      ? await resolveSideVehicleId(from_warehouse === 'side' ? to_side_warehouse_id : (to_side_warehouse_id || side_warehouse_id))
      : null;

    if (from_warehouse === to_warehouse && fromVId === toVId) {
      return res.status(400).json({ success: false, message: 'يجب أن يكون المخزن المحول منه مختلفاً عن المخزن المحول إليه' });
    }

    const fromVehicleObj = fromVId ? await db.getAsync('SELECT name FROM side_warehouses WHERE id = ?', [fromVId]) : null;
    const toVehicleObj = toVId ? await db.getAsync('SELECT name FROM side_warehouses WHERE id = ?', [toVId]) : null;
    const sourceName = from_warehouse === 'main' ? 'المقر الرئيسي' : (fromVehicleObj?.name || 'العربية');
    const targetName = to_warehouse === 'main' ? 'المقر الرئيسي' : (toVehicleObj?.name || 'العربية');

    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const transferNumber = `TRF-${dateStr}-${randNum}`;

    await db.runInTransaction(async (tx) => {
      await executeStockMove({
        product,
        fromWarehouse: from_warehouse,
        toWarehouse: to_warehouse,
        fromVehicleId: fromVId,
        toVehicleId: toVId,
        qty,
        serialNumbers: serial_numbers,
        executor: tx
      });

      await tx.runAsync(`
        INSERT INTO inventory_transfers 
        (transfer_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, to_side_warehouse_id, quantity, transfer_type, notes, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'transfer', ?, ?)
      `, [transferNumber, product_id, from_warehouse, to_warehouse, fromVId || toVId || null, toVId || null, qty, notes || `${sourceName} ← ${targetName}`, req.user.id]);
    });

    const updatedProduct = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);

    res.json({
      success: true,
      message: `تم تحويل ${qty} قطعة من ${sourceName} إلى ${targetName} بنجاح`,
      transfer_number: transferNumber,
      product: updatedProduct
    });
  } catch (err) {
    console.error('Error executing transfer:', err);
    res.status(err.status || 400).json({ success: false, message: safeErrorMessage(err, 'خطأ في تنفيذ عملية التحويل') });
  }
});

// POST /api/warehouse/adjust - Adjust stock directly in specified warehouse / vehicle (Admin only)
router.post('/adjust', verifyToken, requireAdmin, async (req, res) => {
  const { product_id, warehouse = 'main', side_warehouse_id = null, adjustment, reason } = req.body;

  const adj = Number(adjustment);
  if (!product_id || adjustment === undefined || !Number.isFinite(adj) || !Number.isInteger(adj) || adj === 0) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد المنتج ومقدار تعديل صحيح غير صفري' });
  }

  const targetWarehouse = warehouse === 'side' ? 'side' : 'main';

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const newQty = await db.runInTransaction(async (tx) => {
      let resolvedVId = null;
      let nextStock = 0;
      if (targetWarehouse === 'main') {
        const upd = await tx.runAsync(
          'UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ? AND stock_quantity + ? >= 0',
          [adj, product_id, adj]
        );
        if (!upd || upd.changes !== 1) {
          const err = new Error('الكمية الناتجة لا يمكن أن تكون بالسالب');
          err.status = 400;
          throw err;
        }
        const refreshed = await tx.getAsync('SELECT stock_quantity FROM products WHERE id = ?', [product_id]);
        nextStock = Number(refreshed?.stock_quantity || 0);
      } else {
        resolvedVId = await resolveSideVehicleId(side_warehouse_id, tx);
        nextStock = await adjustVehicleProductStock(resolvedVId, product_id, adj, tx);
      }

      const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randNum = Math.floor(1000 + Math.random() * 9000);
      const adjNumber = `ADJ-${dateStr}-${randNum}`;

      await tx.runAsync(`
        INSERT INTO inventory_transfers 
        (transfer_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, quantity, transfer_type, notes, user_id)
        VALUES (?, ?, ?, ?, ?, ?, 'adjustment', ?, ?)
      `, [
        adjNumber, 
        product_id, 
        adj < 0 ? targetWarehouse : 'adjustment', 
        adj > 0 ? targetWarehouse : 'adjustment', 
        resolvedVId,
        Math.abs(adj), 
        reason || 'تسوية يدوية للرصيد', 
        req.user.id
      ]);

      return nextStock;
    });

    const updatedProduct = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    res.json({
      success: true,
      message: `تم تسوية رصيد ${targetWarehouse === 'main' ? 'المقر الرئيسي' : 'العربية / المخزن الجانبي'} بنجاح ليصبح ${newQty}`,
      product: updatedProduct
    });
  } catch (err) {
    console.error('Error adjusting stock:', err);
    res.status(err.status || 400).json({ success: false, message: safeErrorMessage(err, 'خطأ في تسوية الرصيد') });
  }
});

// GET /api/warehouse/transfers - Get transfer movement logs
router.get('/transfers', verifyToken, requireAdminOrPermission('side-warehouse', 'inventory-audit', 'reports'), async (req, res) => {
  try {
    const transfers = await db.allAsync(`
      SELECT t.*, p.name as product_name, p.code as product_code, p.unit, u.name as user_name,
             sw1.name as side_vehicle_name, sw2.name as to_side_vehicle_name
      FROM inventory_transfers t
      JOIN products p ON t.product_id = p.id
      LEFT JOIN users u ON t.user_id = u.id
      LEFT JOIN side_warehouses sw1 ON t.side_warehouse_id = sw1.id
      LEFT JOIN side_warehouses sw2 ON t.to_side_warehouse_id = sw2.id
      ORDER BY t.id DESC
      LIMIT 200
    `);

    res.json({ success: true, transfers: (transfers || []).map(enrichTransferRoute) });
  } catch (err) {
    console.error('Error fetching transfers:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل التحويلات' });
  }
});

// POST /api/warehouse/audits - Perform & Commit Inventory Audit & Settlement (Admin only)
router.post('/audits', verifyToken, requireAdmin, async (req, res) => {
  const { warehouse = 'all', items, notes } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'يجب إدراج الأصناف المراد جردها وتسويتها' });
  }

  try {
    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const auditNumber = `AUD-${dateStr}-${randNum}`;

    let totalDiscrepancy = 0;
    const auditItemsData = [];

    // Process each item and validate actual_stock
    for (const it of items) {
      const prod = await db.getAsync('SELECT * FROM products WHERE id = ?', [it.product_id]);
      if (!prod) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${it.product_id} غير موجود` });
      }

      const targetWh = it.warehouse === 'side' ? 'side' : 'main';
      const actualStock = Number(it.actual_stock);
      if (!Number.isFinite(actualStock) || !Number.isInteger(actualStock) || actualStock < 0) {
        return res.status(400).json({ success: false, message: `الكمية الفعلية للصنف (${prod.name}) يجب أن تكون عدداً صحيحاً غير سالب` });
      }
      const sideVId = targetWh === 'side' ? await resolveSideVehicleId(it.side_warehouse_id || null) : null;
      const systemStock = targetWh === 'main'
        ? Number(prod.stock_quantity || 0)
        : await getVehicleProductQty(sideVId, it.product_id);
      const difference = actualStock - systemStock;

      totalDiscrepancy += Math.abs(difference);

      auditItemsData.push({
        product_id: it.product_id,
        warehouse: targetWh,
        side_vehicle_id: sideVId,
        system_stock: systemStock,
        actual_stock: actualStock,
        difference,
        notes: it.notes || ''
      });
    }

    const auditId = await db.runInTransaction(async (tx) => {
      const auditResult = await tx.runAsync(`
        INSERT INTO inventory_audits (audit_number, warehouse, total_items, total_discrepancy, status, notes, audited_by_user_id)
        VALUES (?, ?, ?, ?, 'completed', ?, ?)
      `, [auditNumber, warehouse, auditItemsData.length, totalDiscrepancy, notes || 'محضر جرد وتسوية مخازن', req.user.id]);

      const newAuditId = auditResult.lastID;

      for (const it of auditItemsData) {
        await tx.runAsync(`
          INSERT INTO inventory_audit_items (audit_id, product_id, warehouse, system_stock, actual_stock, difference, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [newAuditId, it.product_id, it.warehouse, it.system_stock, it.actual_stock, it.difference, it.notes]);

        if (it.difference !== 0) {
          if (it.warehouse === 'main') {
            await tx.runAsync('UPDATE products SET stock_quantity = ? WHERE id = ?', [it.actual_stock, it.product_id]);
          } else {
            await adjustVehicleProductStock(it.side_vehicle_id, it.product_id, it.difference, tx);
          }

          await tx.runAsync(`
            INSERT INTO inventory_transfers (transfer_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, quantity, transfer_type, notes, user_id)
            VALUES (?, ?, ?, ?, ?, ?, 'settlement', ?, ?)
          `, [
            `${auditNumber}-${it.product_id}-${it.side_vehicle_id || 'main'}`,
            it.product_id,
            it.difference < 0 ? it.warehouse : 'audit',
            it.difference > 0 ? it.warehouse : 'audit',
            it.side_vehicle_id || null,
            Math.abs(it.difference),
            `تسوية جرد محضر رقم ${auditNumber}: ${it.difference > 0 ? 'زيادة' : 'عجز'} ${Math.abs(it.difference)} قطعة`,
            req.user.id
          ]);
        }
      }

      return newAuditId;
    });

    res.json({
      success: true,
      message: `تم اعتماد وتسوية محضر الجرد رقم ${auditNumber} بنجاح لعدد ${auditItemsData.length} صنف`,
      audit_id: auditId,
      audit_number: auditNumber,
      total_items: auditItemsData.length,
      total_discrepancy: totalDiscrepancy
    });
  } catch (err) {
    console.error('Error committing inventory audit:', err);
    res.status(err.status || 500).json({ success: false, message: safeErrorMessage(err, 'خطأ في اعتماد وتسوية الجرد') });
  }
});

// GET /api/warehouse/audits - Get list of past inventory audits
router.get('/audits', verifyToken, requireAdminOrPermission('inventory-audit', 'side-warehouse', 'reports'), async (req, res) => {
  try {
    const audits = await db.allAsync(`
      SELECT a.*, u.name as auditor_name
      FROM inventory_audits a
      LEFT JOIN users u ON a.audited_by_user_id = u.id
      ORDER BY a.id DESC
      LIMIT 100
    `);

    res.json({ success: true, audits });
  } catch (err) {
    console.error('Error fetching audits:', err);
    res.status(500).json({ success: false, message: 'خطأ في استرجاع محاضر الجرد' });
  }
});

// GET /api/warehouse/audits/:id - Get details of specific inventory audit
router.get('/audits/:id', verifyToken, requireAdminOrPermission('inventory-audit', 'side-warehouse', 'reports'), async (req, res) => {
  try {
    const audit = await db.getAsync(`
      SELECT a.*, u.name as auditor_name
      FROM inventory_audits a
      LEFT JOIN users u ON a.audited_by_user_id = u.id
      WHERE a.id = ?
    `, [req.params.id]);

    if (!audit) {
      return res.status(404).json({ success: false, message: 'محضر الجرد غير موجود' });
    }

    const items = await db.allAsync(`
      SELECT ai.*, p.name as product_name, p.code as product_code, p.unit, p.unit_price, p.purchase_price
      FROM inventory_audit_items ai
      JOIN products p ON ai.product_id = p.id
      WHERE ai.audit_id = ?
    `, [req.params.id]);

    res.json({ success: true, audit, items });
  } catch (err) {
    console.error('Error fetching audit details:', err);
    res.status(500).json({ success: false, message: 'خطأ في استرجاع تفاصيل محضر الجرد' });
  }
});


// POST /api/warehouse/request-stock - Submit request for stock transfer (requires Storekeeper approval)
router.post('/request-stock', verifyToken, async (req, res) => {
  const {
    product_id,
    from_warehouse = 'side',
    to_warehouse = 'main',
    side_warehouse_id = null,
    to_side_warehouse_id = null,
    trip_id = null,
    quantity,
    serial_numbers = null,
    notes
  } = req.body;

  if (!product_id || !quantity || Number(quantity) <= 0) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد المنتج والكمية المطلوبة أكبر من الصفر' });
  }

  const fromVId = from_warehouse === 'side' ? await resolveSideVehicleId(side_warehouse_id) : null;
  const toVId = to_warehouse === 'side'
    ? await resolveSideVehicleId(from_warehouse === 'side' ? to_side_warehouse_id : (to_side_warehouse_id || side_warehouse_id))
    : null;

  if (from_warehouse === to_warehouse && fromVId === toVId) {
    return res.status(400).json({ success: false, message: 'يجب أن يكون المخزن المحول منه مختلفاً عن المخزن المستلم' });
  }

  const qty = Number(quantity);

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const currentSourceQty = from_warehouse === 'main'
      ? Number(product.stock_quantity)
      : await getVehicleProductQty(fromVId, product_id);

    const fromVehicleObj = fromVId ? await db.getAsync('SELECT name FROM side_warehouses WHERE id = ?', [fromVId]) : null;
    const toVehicleObj = toVId ? await db.getAsync('SELECT name FROM side_warehouses WHERE id = ?', [toVId]) : null;

    if (currentSourceQty < qty) {
      const sourceName = from_warehouse === 'main' ? 'المقر الرئيسي' : (fromVehicleObj?.name || 'العربية / المخزن الجانبي');
      return res.status(400).json({
        success: false,
        message: `الرصيد المتاح في ${sourceName} (${currentSourceQty} قطعة) غير كافٍ لصرف الطلب (${qty} قطعة)`
      });
    }

    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const randNum = Math.floor(1000 + Math.random() * 9000);
    const requestNumber = `SRQ-${dateStr}-${randNum}`;

    const user = await db.getAsync('SELECT name, role FROM users WHERE id = ?', [req.user.id]);

    const resolvedTripId = trip_id ? Number(trip_id) : null;
    if (resolvedTripId) {
      const linkedTrip = await db.getAsync('SELECT id FROM trips WHERE id = ?', [resolvedTripId]);
      if (!linkedTrip) {
        return res.status(404).json({ success: false, message: 'أمر الشغل المرتبط غير موجود' });
      }
    }

    // Validate serial_numbers if provided or required for serialized product transfer
    const cleanSerials = Array.isArray(serial_numbers)
      ? serial_numbers.map(s => String(s || '').trim()).filter(Boolean)
      : [];
    const mustRequireSerials = Boolean(product.has_serial) && (
      Array.isArray(serial_numbers) ||
      req.user.role === 'rep' ||
      Boolean(resolvedTripId)
    );

    if (mustRequireSerials && cleanSerials.length !== qty) {
      return res.status(400).json({
        success: false,
        message: `الصنف (${product.name}) مفعل به تتبع السيريال — يجب تحديد ${qty} سيريال بدقة للتحويل (المحدد: ${cleanSerials.length})`
      });
    }

    if (cleanSerials.length > 0) {
      const snSet = new Set();
      for (const sn of cleanSerials) {
        if (snSet.has(sn)) {
          return res.status(400).json({ success: false, message: `السيريال (${sn}) مكرر في طلب التحويل` });
        }
        snSet.add(sn);

        const sRec = await db.getAsync(
          'SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ?',
          [product_id, sn]
        );
        if (!sRec) {
          return res.status(400).json({ success: false, message: `السيريال (${sn}) غير مسجل للصنف (${product.name})` });
        }
        if (sRec.status !== 'in_stock') {
          return res.status(400).json({ success: false, message: `السيريال (${sn}) غير متاح للتحويل (حالته: ${sRec.status})` });
        }
        if (from_warehouse === 'main') {
          if (sRec.warehouse === 'side') {
            return res.status(400).json({ success: false, message: `السيريال (${sn}) ليس في المقر الرئيسي` });
          }
        } else if (sRec.warehouse !== 'side' || (sRec.side_warehouse_id && Number(sRec.side_warehouse_id) !== Number(fromVId))) {
          return res.status(400).json({ success: false, message: `السيريال (${sn}) غير موجود في العربية المصدر المحددة` });
        }
      }
    }

    const serialsJson = cleanSerials.length > 0 ? JSON.stringify(cleanSerials) : null;

    const result = await db.runAsync(`
      INSERT INTO stock_requests 
      (request_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, to_side_warehouse_id, trip_id, quantity, serial_numbers, notes, requested_by_user_id, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `, [requestNumber, product_id, from_warehouse, to_warehouse, fromVId || toVId || null, toVId || null, resolvedTripId, qty, serialsJson, notes || '', req.user.id]);

    const requestId = result.lastID;

    const payload = enrichTransferRoute({
      id: requestId,
      request_number: requestNumber,
      product_id,
      product_name: product.name,
      product_code: product.code,
      unit: product.unit,
      from_warehouse,
      to_warehouse,
      side_warehouse_id: fromVId || toVId || null,
      to_side_warehouse_id: toVId || null,
      side_vehicle_name: fromVehicleObj?.name || (from_warehouse === 'main' ? toVehicleObj?.name : null) || null,
      to_side_vehicle_name: toVehicleObj?.name || null,
      from_vehicle_name: fromVehicleObj?.name || null,
      to_vehicle_name: toVehicleObj?.name || null,
      trip_id: resolvedTripId,
      quantity: qty,
      serial_numbers: cleanSerials,
      notes: notes || '',
      requested_by_user_id: req.user.id,
      requester_name: user?.name || req.user.username,
      status: 'pending',
      created_at: new Date().toISOString()
    });

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:side-warehouse').to('perm:inventory-audit').emit('new-stock-request', payload);
    }

    res.status(201).json({
      success: true,
      message: 'تم إرسال طلب صرف الكمية بنجاح، بانتظار موافقة وصرف أمين المخازن',
      request: payload
    });
  } catch (err) {
    console.error('Error submitting stock request:', err);
    res.status(500).json({ success: false, message: 'خطأ في إرسال طلب صرف المخزون' });
  }
});

// GET /api/warehouse/stock-requests - Fetch stock transfer requests
router.get('/stock-requests', verifyToken, async (req, res) => {
  try {
    const { status } = req.query;
    let query = `
      SELECT sr.*, 
        p.name as product_name, p.code as product_code, p.unit, p.stock_quantity, p.side_stock_quantity, p.has_serial,
        u1.name as requester_name,
        u2.name as storekeeper_name,
        sw1.name as side_vehicle_name,
        sw2.name as to_side_vehicle_name
      FROM stock_requests sr
      JOIN products p ON sr.product_id = p.id
      LEFT JOIN users u1 ON sr.requested_by_user_id = u1.id
      LEFT JOIN users u2 ON sr.storekeeper_id = u2.id
      LEFT JOIN side_warehouses sw1 ON sr.side_warehouse_id = sw1.id
      LEFT JOIN side_warehouses sw2 ON sr.to_side_warehouse_id = sw2.id
      WHERE 1=1
    `;
    const canViewAllRequests = req.user.role === 'admin' ||
      (Array.isArray(req.user.permissions) && (req.user.permissions.includes('side-warehouse') || req.user.permissions.includes('inventory-audit') || req.user.permissions.includes('work-plan')));
    const params = [];
    if (!canViewAllRequests) {
      query += ' AND sr.requested_by_user_id = ?';
      params.push(req.user.id);
    }
    if (status && status !== 'all') {
      query += ' AND sr.status = ?';
      params.push(status);
    }
    query += ' ORDER BY sr.id DESC';

    const requests = await db.allAsync(query, params);
    const enriched = (requests || []).map(r => {
      let parsedSerials = [];
      if (r.serial_numbers) {
        try {
          parsedSerials = typeof r.serial_numbers === 'string' ? JSON.parse(r.serial_numbers) : r.serial_numbers;
        } catch (_) {
          parsedSerials = [];
        }
      }
      return enrichTransferRoute({
        ...r,
        serial_numbers: Array.isArray(parsedSerials) ? parsedSerials : []
      });
    });
    res.json({ success: true, requests: enriched });
  } catch (err) {
    console.error('Error fetching stock requests:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب طلبات المخزون' });
  }
});

// POST /api/warehouse/stock-requests/:id/respond - Storekeeper approves or rejects the stock request
router.post('/stock-requests/:id/respond', verifyToken, requireAdminOrPermission('side-warehouse', 'inventory-audit'), async (req, res) => {
  const { id } = req.params;
  const { action, notes, serial_numbers } = req.body; // 'approve' | 'reject'

  if (!['approve', 'reject'].includes(action)) {
    return res.status(400).json({ success: false, message: 'إجراء غير صالح (يجب أن يكون approve أو reject)' });
  }

  try {
    const request = await db.getAsync('SELECT * FROM stock_requests WHERE id = ?', [id]);
    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب الصرف غير موجود' });
    }

    if (req.user.role !== 'admin' && Number(request.requested_by_user_id) === Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'لا يمكنك اعتماد طلب مخزون قمت بإنشائه بنفسك' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تم اتخاذ قرار مسبق بشأن هذا الطلب' });
    }

    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [request.product_id]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    let effectiveSerials = Array.isArray(serial_numbers) ? serial_numbers : null;
    if ((!effectiveSerials || effectiveSerials.length === 0) && request.serial_numbers) {
      try {
        const stored = typeof request.serial_numbers === 'string' ? JSON.parse(request.serial_numbers) : request.serial_numbers;
        if (Array.isArray(stored) && stored.length > 0) {
          effectiveSerials = stored;
        }
      } catch (_) {}
    }

    let tripReadyPromoted = false;
    if (action === 'approve') {
      const qty = Number(request.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ success: false, message: 'كمية طلب الصرف غير صالحة' });
      }
      await db.runInTransaction(async (tx) => {
        const claim = await tx.runAsync(`
          UPDATE stock_requests 
          SET status = 'approved', storekeeper_id = ?, storekeeper_notes = ?, resolved_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `, [req.user.id, notes || '', id]);
        if (!claim || claim.changes !== 1) {
          const err = new Error('تم اتخاذ قرار مسبق بشأن هذا الطلب');
          err.status = 409;
          throw err;
        }

        const fromVId = request.from_warehouse === 'side' ? await resolveSideVehicleId(request.side_warehouse_id, tx) : null;
        const toVId = request.to_warehouse === 'side'
          ? await resolveSideVehicleId(request.from_warehouse === 'side' ? request.to_side_warehouse_id : (request.to_side_warehouse_id || request.side_warehouse_id), tx)
          : null;

        await executeStockMove({
          product,
          fromWarehouse: request.from_warehouse,
          toWarehouse: request.to_warehouse,
          fromVehicleId: fromVId,
          toVehicleId: toVId,
          qty,
          serialNumbers: effectiveSerials,
          executor: tx
        });

        const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
        const randNum = Math.floor(1000 + Math.random() * 9000);
        const transferNumber = `TRF-${dateStr}-${randNum}`;

        await tx.runAsync(`
          INSERT INTO inventory_transfers 
          (transfer_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, to_side_warehouse_id, quantity, transfer_type, notes, user_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'stock_request_approved', ?, ?)
        `, [transferNumber, request.product_id, request.from_warehouse, request.to_warehouse, fromVId || toVId || null, toVId || null, qty, `بناءً على طلب صرف رقم ${request.request_number} - ${notes || ''}`, req.user.id]);

        if (request.trip_id) {
          const linkedTrip = await tx.getAsync('SELECT * FROM trips WHERE id = ?', [Number(request.trip_id)]);
          const pendingOther = await tx.getAsync(
            "SELECT COUNT(*) as c FROM stock_requests WHERE trip_id = ? AND status = 'pending'",
            [Number(request.trip_id)]
          );
          let remainingShortages = [];
          if (linkedTrip && linkedTrip.stock_source === 'vehicle' && linkedTrip.vehicle_id && !linkedTrip.linked_invoice_id && linkedTrip.pending_invoice_payload) {
            const shRes = await computeVehicleStockShortages({
              vehicleId: Number(linkedTrip.vehicle_id),
              pendingInvoicePayload: linkedTrip.pending_invoice_payload,
              executor: tx
            });
            remainingShortages = shRes.shortages || [];
          }
          if ((Number(pendingOther?.c) || 0) === 0 && remainingShortages.length === 0) {
            const promoUpd = await tx.runAsync(`
              UPDATE trips
              SET status = 'ready_to_confirm',
                  work_order_status = 'ready_to_confirm'
              WHERE id = ? AND status = 'preparing'
            `, [Number(request.trip_id)]);
            if (promoUpd && promoUpd.changes > 0) {
              tripReadyPromoted = true;
            }
          }
        }
      });
    } else {
      const rejUpd = await db.runAsync(`
        UPDATE stock_requests 
        SET status = 'rejected', storekeeper_id = ?, storekeeper_notes = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `, [req.user.id, notes || '', id]);
      if (!rejUpd || rejUpd.changes !== 1) {
        return res.status(409).json({ success: false, message: 'تم اتخاذ قرار مسبق بشأن هذا الطلب' });
      }
    }

    const updated = await db.getAsync('SELECT * FROM stock_requests WHERE id = ?', [id]);

    const io = req.app.get('io');
    if (io) {
      let target = io.to('role:admin').to('perm:side-warehouse').to('perm:inventory-audit');
      if (request.requested_by_user_id) {
        target = target.to(`user:${request.requested_by_user_id}`);
      }
      target.emit(`stock-request-resolved-${id}`, {
        id: Number(id),
        status: action === 'approve' ? 'approved' : 'rejected',
        product_id: request.product_id,
        quantity: request.quantity,
        storekeeper_notes: notes || ''
      });
      target.emit('stock-request-updated', updated);
      if (action === 'approve' && request.trip_id && tripReadyPromoted) {
        io.to('role:admin').to('perm:work-plan').to('perm:active-trips').to('perm:dispatch').emit('trip-preparation-ready', {
          tripId: Number(request.trip_id),
          stock_request_id: Number(id),
          product_name: product.name,
          quantity: request.quantity,
          message: `تمت الموافقة على تحويل (${product.name}) واكتمل تجهيز أمر الشغل #أمر-${request.trip_id} — بانتظار تأكيد المدير للبدء`
        });
      }
    }

    res.json({
      success: true,
      message: action === 'approve' ? 'تمت موافقة أمين المخزن وصرف الكمية ونقلها بنجاح' : 'تم رفض طلب الصرف',
      status: action === 'approve' ? 'approved' : 'rejected'
    });
  } catch (err) {
    console.error('Error responding to stock request:', err);
    res.status(err.status || 500).json({ success: false, message: safeErrorMessage(err, 'خطأ في معالجة طلب الصرف') });
  }
});

module.exports = router;

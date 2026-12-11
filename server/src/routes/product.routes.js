const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { db } = require('../config/db');
const { safeErrorMessage } = require('../utils/securityHelpers');
const { verifyToken, requireAdmin, requireAdminOrPermission, requireScopedActionToken } = require('../middleware/auth');
const { resolveSideVehicleId, adjustVehicleProductStock } = require('../utils/vehicleStock');

const requireProductsRead = requireAdminOrPermission(
  'products', 'sales', 'returns', 'purchases', 'purchase-returns',
  'side-warehouse', 'inventory-audit', 'barcode-print', 'customer-offers',
  'dispatch', 'work-plan', 'users', 'reports'
);
const requireProductsManage = requireAdminOrPermission('products');
const requireProductAction = requireScopedActionToken({ actionTypes: ['edit', 'delete'], resourceNames: ['منتج / صنف', 'product'] });
const requireBulkPriceAction = requireScopedActionToken({ actionTypes: ['edit'], resourceNames: ['منتج / صنف', 'product'], idParam: null });

// GET /api/products/services - Any authenticated user (incl. Reps) can list active services catalog
router.get('/services', verifyToken, async (req, res) => {
  try {
    const services = await db.allAsync(`
      SELECT id, code, name, unit, unit_price, wholesale_price, service_type, category, COALESCE(status, 'active') as status
      FROM products
      WHERE item_type = 'service' AND COALESCE(status, 'active') = 'active'
      ORDER BY CASE service_type WHEN 'maintenance' THEN 1 WHEN 'setup' THEN 2 WHEN 'installation' THEN 3 ELSE 4 END ASC, id ASC
    `);
    res.json({ success: true, services });
  } catch (err) {
    console.error('Error in GET /api/products/services:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب جدول الخدمات' });
  }
});

// GET /api/products/catalog - Authenticated reps & staff can list active products at official Admin prices
router.get('/catalog', verifyToken, async (req, res) => {
  try {
    const products = await db.allAsync(`
      SELECT id, code, name, unit, unit_price, wholesale_price, stock_quantity, has_serial,
             COALESCE(item_type, 'product') as item_type, category, COALESCE(status, 'active') as status
      FROM products
      WHERE COALESCE(item_type, 'product') != 'service'
        AND COALESCE(item_type, 'product') != 'bundle'
        AND COALESCE(status, 'active') = 'active'
      ORDER BY name ASC, id ASC
    `);

    const serialRows = await db.allAsync(`
      SELECT product_id, serial_number
      FROM product_serials
      WHERE status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)
      ORDER BY id ASC
    `);
    const serialMap = new Map();
    for (const row of serialRows || []) {
      const pid = Number(row.product_id);
      if (!serialMap.has(pid)) serialMap.set(pid, []);
      serialMap.get(pid).push(row.serial_number);
    }

    const catalog = (products || []).map(p => ({
      ...p,
      available_serials: Number(p.has_serial) === 1 ? (serialMap.get(Number(p.id)) || []) : []
    }));

    res.json({ success: true, products: catalog });
  } catch (err) {
    console.error('Error in GET /api/products/catalog:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب قائمة المنتجات المعتمدة' });
  }
});

// GET /api/products (Authorized staff roles, filtered by department & sensitive fields)
router.get('/', verifyToken, requireProductsRead, async (req, res) => {
  try {
    const userPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    const canViewCostAndComm = req.user.role === 'admin' || ['products', 'purchases', 'purchase-returns', 'reports'].some(p => userPerms.includes(p));
    const canViewAllDepts = req.user.role === 'admin' || ['products', 'purchases', 'purchase-returns', 'reports', 'inventory-audit', 'side-warehouse'].some(p => userPerms.includes(p));

    let deptClause = '';
    const params = [];
    if (!canViewAllDepts && req.user.sales_department) {
      deptClause = ' WHERE p.department = ?';
      params.push(req.user.sales_department);
    }

    const products = await db.allAsync(`
      SELECT p.*,
        COALESCE(p.status, 'active') as status,
        COALESCE(p.status_note, '') as status_note,
        p.status_updated_at
      FROM products p
      ${deptClause}
      ORDER BY p.id ASC
    `, params);

    // Fetch bundle items for bundle products
    const bundleItemsMap = {};
    try {
      const bundleRows = await db.allAsync(`
        SELECT bi.id as bundle_item_id, bi.bundle_id, bi.product_id, bi.quantity,
               p.name, p.code, p.barcode, p.unit, p.unit_price, p.wholesale_price, p.purchase_price,
               p.stock_quantity, p.has_serial, p.item_type
        FROM product_bundle_items bi
        JOIN products p ON bi.product_id = p.id
      `);

      for (const bRow of bundleRows) {
        if (!bundleItemsMap[bRow.bundle_id]) {
          bundleItemsMap[bRow.bundle_id] = [];
        }
        bundleItemsMap[bRow.bundle_id].push(bRow);
      }
    } catch (e) {
      console.warn('Could not load bundle items:', e.message);
    }

    // Attach bundle_items and compute dynamic bundle stock & serial requirement
    for (const p of products) {
      if (p.item_type === 'bundle' || bundleItemsMap[p.id]) {
        p.bundle_items = bundleItemsMap[p.id] || [];
        if (p.bundle_items.length > 0) {
          // Dynamic stock is minimum available bundles from components
          const maxBundles = Math.min(
            ...p.bundle_items.map(bi => {
              if (bi.item_type === 'service') return 999999;
              const reqQty = Number(bi.quantity) || 1;
              return Math.floor((Number(bi.stock_quantity) || 0) / reqQty);
            })
          );
          p.stock_quantity = maxBundles >= 0 ? maxBundles : 0;
          // If any component product requires serial, mark bundle as requiring serials
          p.has_serial = p.bundle_items.some(bi => Boolean(bi.has_serial)) ? 1 : 0;
        }
      } else {
        p.bundle_items = [];
      }
    }

    // Attach per-vehicle side warehouse stock breakdown for multi-vehicle transfers UI
    try {
      const vehStockRows = await db.allAsync(`
        SELECT sws.product_id, sws.warehouse_id, sws.quantity, sw.name as vehicle_name, sw.plate_number
        FROM side_warehouse_stock sws
        JOIN side_warehouses sw ON sws.warehouse_id = sw.id
        WHERE sws.quantity > 0
        ORDER BY sw.id ASC
      `);
      const breakdownMap = {};
      for (const r of vehStockRows) {
        if (!breakdownMap[r.product_id]) breakdownMap[r.product_id] = [];
        breakdownMap[r.product_id].push(r);
      }
      for (const p of products) {
        p.vehicle_breakdown = breakdownMap[p.id] || [];
      }
    } catch (vbErr) {}

    const serializedProducts = canViewCostAndComm
      ? products
      : products.map(({ purchase_price, commission_type, commission_value, commission_base, bundle_items, vehicle_breakdown, ...rest }) => ({
          ...rest,
          bundle_items: Array.isArray(bundle_items)
            ? bundle_items.map(({ purchase_price: _bp, ...bRest }) => bRest)
            : [],
          vehicle_breakdown: Array.isArray(vehicle_breakdown)
            ? vehicle_breakdown.map(({ plate_number: _pn, ...vRest }) => vRest)
            : []
        }));

    res.json({ success: true, products: serializedProducts });
  } catch (err) {
    console.error('Error in GET /api/products:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب قائمة المنتجات' });
  }
});

async function computeBundleTotalsFromDb(bundleItems = [], installationFee = 0) {
  let retailSum = 0;
  let wholesaleSum = 0;
  for (const bi of bundleItems || []) {
    if (!bi || !bi.product_id) continue;
    const p = await db.getAsync('SELECT unit_price, wholesale_price FROM products WHERE id = ?', [Number(bi.product_id)]);
    if (!p) continue;
    const q = Math.max(1, Number(bi.quantity) || 1);
    const rPrice = Number(p.unit_price || 0);
    const wPrice = (p.wholesale_price !== null && p.wholesale_price !== undefined && Number(p.wholesale_price) > 0)
      ? Number(p.wholesale_price)
      : rPrice;
    retailSum += q * rPrice;
    wholesaleSum += q * wPrice;
  }
  const cleanFee = Math.max(0, Number(installationFee || 0) || 0);
  return {
    totalRetail: Math.round((retailSum + cleanFee) * 100) / 100,
    totalWholesale: Math.round((wholesaleSum + cleanFee) * 100) / 100
  };
}

// POST /api/products (Admin only)
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  const { 
    code, name, category, department = '', subcategory = '', unit, unit_price, wholesale_price, purchase_price = 0, stock_quantity, 
    item_type = 'product', barcode = '', has_serial = 0,
    discount_type = null, discount_value = 0, discount_end_date = null,
    min_stock = 5,
    status = 'active', status_note = '',
    bundle_items = [],
    commission_type = 'percent', commission_value = 0, commission_base = 'sales',
    installation_fee = 0, installation_rep_commission = 0, service_type = 'general',
    auto_calculate_price = false
  } = req.body;

  if (!code || !name || (unit_price === undefined && !(item_type === 'bundle' && Array.isArray(bundle_items) && bundle_items.length > 0))) {
    return res.status(400).json({ success: false, message: 'كود المنتج والاسم وسعر البيع حقول مطلوبة' });
  }

  try {
    const existing = await db.getAsync('SELECT id FROM products WHERE code = ?', [code.trim()]);
    if (existing) {
      return res.status(400).json({ success: false, message: 'كود المنتج مسجل مسبقاً' });
    }

    const cleanBarcode = barcode ? String(barcode).trim() : null;
    if (cleanBarcode) {
      const dupBarcode = await db.getAsync('SELECT id, name FROM products WHERE barcode = ?', [cleanBarcode]);
      if (dupBarcode) {
        return res.status(400).json({
          success: false,
          message: `الباركود (${cleanBarcode}) مستخدم بالفعل للصنف (${dupBarcode.name})`
        });
      }
    }

    let retailPrice = Number(unit_price || 0);
    let resolvedWholesalePrice = wholesale_price !== undefined && wholesale_price !== null && wholesale_price !== ''
      ? Number(wholesale_price)
      : retailPrice;
    if (item_type === 'bundle' && Array.isArray(bundle_items) && bundle_items.length > 0 && (auto_calculate_price === true || unit_price === undefined)) {
      const calcTotals = await computeBundleTotalsFromDb(bundle_items, installation_fee);
      retailPrice = calcTotals.totalRetail;
      resolvedWholesalePrice = calcTotals.totalWholesale;
    }
    const purchaseNum = Number(purchase_price || 0);
    const stockNum = stock_quantity !== undefined && stock_quantity !== null && stock_quantity !== '' ? Number(stock_quantity) : 0;
    const discountNum = Number(discount_value || 0);
    const minStockNum = min_stock !== undefined && min_stock !== null && min_stock !== '' ? Number(min_stock) : 5;

    if (!Number.isFinite(retailPrice) || retailPrice < 0 ||
        !Number.isFinite(resolvedWholesalePrice) || resolvedWholesalePrice < 0 ||
        !Number.isFinite(purchaseNum) || purchaseNum < 0 ||
        !Number.isFinite(stockNum) || !Number.isInteger(stockNum) || stockNum < 0 ||
        !Number.isFinite(discountNum) || discountNum < 0 ||
        !Number.isFinite(minStockNum) || minStockNum < 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال أسعار وكميات غير سالبة وصالحة' });
    }

    if (item_type === 'bundle' && Array.isArray(bundle_items)) {
      for (const bi of bundle_items) {
        if (bi.product_id) {
          const bQty = Number(bi.quantity);
          if (!Number.isInteger(bQty) || bQty <= 0) {
            return res.status(400).json({ success: false, message: 'كمية مكونات الباقة يجب أن تكون عدداً صحيحاً موجباً' });
          }
        }
      }
    }

    const resolvedDept = (department || '').trim();
    const resolvedSub = (subcategory || '').trim();
    const resolvedCat = (category || (resolvedSub ? (resolvedDept ? `${resolvedDept} > ${resolvedSub}` : resolvedSub) : resolvedDept)).trim();
    const cleanStatus = ['active', 'inactive'].includes(status) ? status : 'active';
    const cleanStatusNote = (status_note || '').trim();
    const cleanCommType = ['percent', 'fixed', 'none'].includes(commission_type) ? commission_type : 'percent';
    const cleanCommValue = cleanCommType === 'none' ? 0 : (Number(commission_value) || 0);
    if (!Number.isFinite(cleanCommValue) || cleanCommValue < 0) {
      return res.status(400).json({ success: false, message: 'قيمة العمولة غير صالحة' });
    }
    const cleanCommBase = ['sales', 'profit'].includes(commission_base) ? commission_base : 'sales';
    const cleanInstallFee = item_type === 'bundle' ? Number(installation_fee || 0) : 0;
    if (!Number.isFinite(cleanInstallFee) || cleanInstallFee < 0) {
      return res.status(400).json({ success: false, message: 'قيمة رسوم التركيب غير صالحة (يجب أن تكون 0 أو أكبر)' });
    }
    const cleanInstallRepComm = item_type === 'bundle' ? Number(installation_rep_commission || 0) : 0;
    if (!Number.isFinite(cleanInstallRepComm) || cleanInstallRepComm < 0) {
      return res.status(400).json({ success: false, message: 'قيمة عمولة المندوب للتركيب غير صالحة (يجب أن تكون 0 أو أكبر)' });
    }
    const cleanServiceType = item_type === 'service'
      ? (['maintenance', 'setup', 'installation', 'general'].includes(service_type) ? service_type : 'general')
      : 'general';

    const newProductId = await db.runInTransaction(async (tx) => {
      const result = await tx.runAsync(
        `INSERT INTO products 
         (code, name, category, department, subcategory, unit, unit_price, wholesale_price, purchase_price, stock_quantity, item_type, barcode, has_serial, discount_type, discount_value, discount_end_date, min_stock, status, status_note, status_updated_at, commission_type, commission_value, commission_base, installation_fee, installation_rep_commission, service_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?)`,
        [
          code.trim(), 
          name.trim(), 
          resolvedCat,
          resolvedDept,
          resolvedSub,
          unit || (item_type === 'service' ? 'خدمة' : (item_type === 'bundle' ? 'سلة' : 'قطعة')), 
          retailPrice, 
          resolvedWholesalePrice,
          purchaseNum,
          stockNum, 
          item_type,
          barcode ? barcode.trim() : null,
          has_serial ? 1 : 0,
          discount_type || null,
          discountNum,
          discount_end_date || null,
          minStockNum,
          cleanStatus,
          cleanStatusNote,
          cleanCommType,
          cleanCommValue,
          cleanCommBase,
          cleanInstallFee,
          cleanInstallRepComm,
          cleanServiceType
        ]
      );

      const insertedId = result.lastID;

      // Save bundle items if item_type is bundle
      if (item_type === 'bundle' && Array.isArray(bundle_items) && bundle_items.length > 0) {
        for (const bi of bundle_items) {
          if (bi.product_id) {
            await tx.runAsync(
              `INSERT INTO product_bundle_items (bundle_id, product_id, quantity) VALUES (?, ?, ?)`,
              [insertedId, Number(bi.product_id), Number(bi.quantity)]
            );
          }
        }
      }

      return insertedId;
    });

    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [newProductId]);
    if (item_type === 'bundle') {
      const bItems = await db.allAsync(`
        SELECT bi.id as bundle_item_id, bi.bundle_id, bi.product_id, bi.quantity,
               p.name, p.code, p.barcode, p.unit, p.unit_price, p.wholesale_price, p.has_serial, p.stock_quantity
        FROM product_bundle_items bi
        JOIN products p ON bi.product_id = p.id
        WHERE bi.bundle_id = ?
      `, [newProductId]);
      product.bundle_items = bItems;
    }

    res.status(201).json({ success: true, message: 'تم إضافة المنتج بنجاح', product });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في إضافة المنتج' });
  }
});

// PUT /api/products/:id (Admin or Action Token)
router.put('/:id', verifyToken, requireProductsManage, requireProductAction, async (req, res) => {
  const { 
    code, name, category, department = '', subcategory = '', unit, unit_price, wholesale_price, purchase_price, stock_quantity, 
    item_type = 'product', barcode = '', has_serial = 0,
    discount_type = null, discount_value = 0, discount_end_date = null,
    min_stock = 5, price_change_reason = '',
    status, status_note,
    bundle_items = [],
    commission_type, commission_value, commission_base,
    installation_fee, installation_rep_commission, service_type,
    auto_calculate_price = false
  } = req.body;
  const productId = req.params.id;

  try {
    const existing = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const resolvedDept = (department || '').trim();
    const resolvedSub = (subcategory || '').trim();
    const resolvedCat = (category || (resolvedSub ? (resolvedDept ? `${resolvedDept} > ${resolvedSub}` : resolvedSub) : resolvedDept)).trim();
    
    let newRetail = Number(unit_price);
    let newWholesale = wholesale_price !== undefined && wholesale_price !== null && wholesale_price !== ''
      ? Number(wholesale_price)
      : (existing.wholesale_price || newRetail);
    const resolvedEffInstallFee = installation_fee !== undefined && installation_fee !== null && installation_fee !== ''
      ? Number(installation_fee)
      : Number(existing.installation_fee || 0);
    if ((item_type || existing.item_type) === 'bundle' && Array.isArray(bundle_items) && bundle_items.length > 0 && auto_calculate_price === true) {
      const calcTotals = await computeBundleTotalsFromDb(bundle_items, resolvedEffInstallFee);
      newRetail = calcTotals.totalRetail;
      newWholesale = calcTotals.totalWholesale;
    }
    const newPurchase = purchase_price !== undefined && purchase_price !== null && purchase_price !== ''
      ? Number(purchase_price)
      : (existing.purchase_price || 0);
    // Preserve existing stock_quantity if client omits it instead of zeroing stock
    const newStockQty = stock_quantity !== undefined && stock_quantity !== null && stock_quantity !== ''
      ? Number(stock_quantity)
      : Number(existing.stock_quantity || 0);
    const discountNum = Number(discount_value || 0);
    const minStockNum = min_stock !== undefined && min_stock !== null && min_stock !== '' ? Number(min_stock) : (existing.min_stock || 5);

    if (!Number.isFinite(newRetail) || newRetail < 0 ||
        !Number.isFinite(newWholesale) || newWholesale < 0 ||
        !Number.isFinite(newPurchase) || newPurchase < 0 ||
        !Number.isFinite(newStockQty) || !Number.isInteger(newStockQty) || newStockQty < 0 ||
        !Number.isFinite(discountNum) || discountNum < 0 ||
        !Number.isFinite(minStockNum) || minStockNum < 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال أسعار وكميات غير سالبة وصالحة' });
    }

    if (item_type === 'bundle' && Array.isArray(bundle_items)) {
      for (const bi of bundle_items) {
        if (bi.product_id) {
          const bQty = Number(bi.quantity);
          if (!Number.isInteger(bQty) || bQty <= 0) {
            return res.status(400).json({ success: false, message: 'كمية مكونات الباقة يجب أن تكون عدداً صحيحاً موجباً' });
          }
        }
      }
    }

    const cleanBarcode = barcode ? String(barcode).trim() : null;
    if (cleanBarcode && cleanBarcode !== existing.barcode) {
      const dupBarcode = await db.getAsync('SELECT id, name FROM products WHERE barcode = ? AND id != ?', [cleanBarcode, productId]);
      if (dupBarcode) {
        return res.status(400).json({
          success: false,
          message: `الباركود (${cleanBarcode}) مستخدم بالفعل للصنف (${dupBarcode.name})`
        });
      }
    }

    const oldRetail = Number(existing.unit_price) || 0;
    const oldWholesale = Number(existing.wholesale_price && existing.wholesale_price > 0 ? existing.wholesale_price : existing.unit_price);

    const cleanCommType = commission_type !== undefined
      ? (['percent', 'fixed', 'none'].includes(commission_type) ? commission_type : 'percent')
      : (existing.commission_type || 'percent');
    const cleanCommValue = cleanCommType === 'none'
      ? 0
      : (commission_value !== undefined ? (Number(commission_value) || 0) : (Number(existing.commission_value) || 0));
    if (!Number.isFinite(cleanCommValue) || cleanCommValue < 0) {
      return res.status(400).json({ success: false, message: 'قيمة العمولة غير صالحة' });
    }
    const cleanCommBase = commission_base !== undefined
      ? (['sales', 'profit'].includes(commission_base) ? commission_base : 'sales')
      : (existing.commission_base || 'sales');
    const resolvedItemType = item_type || existing.item_type || 'product';
    const cleanInstallFee = resolvedItemType === 'bundle'
      ? (installation_fee !== undefined && installation_fee !== null && installation_fee !== ''
          ? Number(installation_fee)
          : Number(existing.installation_fee || 0))
      : 0;
    if (!Number.isFinite(cleanInstallFee) || cleanInstallFee < 0) {
      return res.status(400).json({ success: false, message: 'قيمة رسوم التركيب غير صالحة (يجب أن تكون 0 أو أكبر)' });
    }
    const cleanInstallRepComm = resolvedItemType === 'bundle'
      ? (installation_rep_commission !== undefined && installation_rep_commission !== null && installation_rep_commission !== ''
          ? Number(installation_rep_commission)
          : Number(existing.installation_rep_commission || 0))
      : 0;
    if (!Number.isFinite(cleanInstallRepComm) || cleanInstallRepComm < 0) {
      return res.status(400).json({ success: false, message: 'قيمة عمولة المندوب للتركيب غير صالحة (يجب أن تكون 0 أو أكبر)' });
    }
    const cleanServiceType = resolvedItemType === 'service'
      ? (service_type !== undefined
          ? (['maintenance', 'setup', 'installation', 'general'].includes(service_type) ? service_type : 'general')
          : (existing.service_type || 'general'))
      : 'general';

    await db.runInTransaction(async (tx) => {
      await tx.runAsync(
        `UPDATE products 
         SET code = ?, name = ?, category = ?, department = ?, subcategory = ?, unit = ?, 
             unit_price = ?, wholesale_price = ?, purchase_price = ?, stock_quantity = ?, 
             item_type = ?, barcode = ?, has_serial = ?, discount_type = ?, discount_value = ?, discount_end_date = ?, min_stock = ?,
             commission_type = ?, commission_value = ?, commission_base = ?, installation_fee = ?, installation_rep_commission = ?, service_type = ?
         WHERE id = ?`,
        [
          code.trim(), 
          name.trim(), 
          resolvedCat,
          resolvedDept,
          resolvedSub,
          unit || (item_type === 'service' ? 'خدمة' : (item_type === 'bundle' ? 'سلة' : 'قطعة')), 
          newRetail, 
          newWholesale,
          newPurchase,
          newStockQty, 
          item_type || 'product',
          barcode ? barcode.trim() : null,
          has_serial ? 1 : 0,
          discount_type || null,
          discountNum,
          discount_end_date || null,
          minStockNum,
          cleanCommType,
          cleanCommValue,
          cleanCommBase,
          cleanInstallFee,
          cleanInstallRepComm,
          cleanServiceType,
          productId
        ]
      );

      // Update bundle items if item_type is bundle
      if (item_type === 'bundle') {
        await tx.runAsync('DELETE FROM product_bundle_items WHERE bundle_id = ?', [productId]);
        if (Array.isArray(bundle_items) && bundle_items.length > 0) {
          for (const bi of bundle_items) {
            if (bi.product_id) {
              await tx.runAsync(
                `INSERT INTO product_bundle_items (bundle_id, product_id, quantity) VALUES (?, ?, ?)`,
                [productId, Number(bi.product_id), Number(bi.quantity)]
              );
            }
          }
        }
      }

      // Update status if passed
      if (status && ['active', 'inactive'].includes(status)) {
        const oldStatus = existing.status || 'active';
        const cleanReason = (status_note || '').trim();
        await tx.runAsync(
          `UPDATE products SET status = ?, status_note = ?, status_updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [status, cleanReason, productId]
        );

        if (oldStatus !== status || cleanReason) {
          await tx.runAsync(
            `INSERT INTO status_change_logs (entity_type, entity_id, old_status, new_status, reason, user_id, user_name)
             VALUES ('product', ?, ?, ?, ?, ?, ?)`,
            [productId, oldStatus, status, cleanReason, req.user?.id || null, req.user?.name || 'المدير العام']
          );
        }
      }

      // Record price history if prices changed
      if (Math.abs(newRetail - oldRetail) > 0.001 || Math.abs(newWholesale - oldWholesale) > 0.001) {
        await tx.runAsync(`
          INSERT INTO product_price_history
          (product_id, old_retail_price, new_retail_price, old_wholesale_price, new_wholesale_price, change_type, adjustment_method, change_value, reason, user_id, user_name, batch_id)
          VALUES (?, ?, ?, ?, ?, 'single', 'direct', ?, ?, ?, ?, ?)
        `, [
          productId,
          oldRetail,
          newRetail,
          oldWholesale,
          newWholesale,
          newRetail - oldRetail,
          price_change_reason || 'تعديل سعر المنتج من بطاقة الصنف',
          req.user?.id || null,
          req.user?.name || 'المدير',
          `SINGLE-${Date.now()}`
        ]);
      }
    });

    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    res.json({ success: true, message: 'تم تعديل المنتج بنجاح', product });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في تعديل المنتج' });
  }
});

// PATCH /api/products/:id/status - Update product active/inactive status with note/reason
router.patch('/:id/status', verifyToken, requireProductsManage, requireProductAction, async (req, res) => {
  const productId = req.params.id;
  const { status, status_note, note } = req.body;
  const reason = (note !== undefined ? note : (status_note || '')).trim();

  if (!status || !['active', 'inactive'].includes(status)) {
    return res.status(400).json({ success: false, message: 'حالة غير صالحة، يجب أن تكون نشط أو غير نشط' });
  }

  try {
    const existing = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const oldStatus = existing.status || 'active';

    await db.runAsync(
      `UPDATE products 
       SET status = ?, status_note = ?, status_updated_at = CURRENT_TIMESTAMP 
       WHERE id = ?`,
      [status, reason, productId]
    );

    try {
      await db.runAsync(
        `INSERT INTO status_change_logs (entity_type, entity_id, old_status, new_status, reason, user_id, user_name)
         VALUES ('product', ?, ?, ?, ?, ?, ?)`,
        [productId, oldStatus, status, reason, req.user?.id || null, req.user?.name || 'المدير العام']
      );
    } catch (logErr) {
      console.warn('Could not write status log:', logErr);
    }

    const updated = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    res.json({
      success: true,
      message: status === 'active' ? 'تم تنشيط المنتج بنجاح' : 'تم تحويل المنتج إلى غير نشط بنجاح',
      product: updated
    });
  } catch (err) {
    console.error('Error changing product status:', err);
    res.status(500).json({ success: false, message: 'خطأ في تحديث حالة المنتج' });
  }
});

// POST /api/products/bulk-price-update (Admin or Action Token)
router.post('/bulk-price-update', verifyToken, requireProductsManage, requireBulkPriceAction, async (req, res) => {
  const {
    target_type = 'selected', // 'single' | 'selected' | 'category' | 'department' | 'all'
    product_ids = [],
    category,
    department,
    apply_to = 'both', // 'retail' | 'wholesale' | 'both'
    adjustment_method = 'percentage', // 'percentage' | 'fixed' | 'set_price'
    adjustment_value = 0,
    rounding = 'none', // 'none' | 'integer' | 'round_5' | 'round_10'
    reason = ''
  } = req.body;

  try {
    if (!['single', 'selected', 'category', 'department', 'all'].includes(target_type)) {
      return res.status(400).json({ success: false, message: 'نوع الاستهداف غير صالح' });
    }
    if (!['percentage', 'fixed', 'set_price'].includes(adjustment_method)) {
      return res.status(400).json({ success: false, message: 'طريقة تعديل السعر غير صالحة' });
    }

    const val = Number(adjustment_value);
    if (!Number.isFinite(val)) {
      return res.status(400).json({ success: false, message: 'قيمة التعديل غير صالحة' });
    }
    if (adjustment_method === 'set_price' && val < 0) {
      return res.status(400).json({ success: false, message: 'السعر المحدد لا يمكن أن يكون سالباً' });
    }
    if (adjustment_method === 'percentage' && val < -100) {
      return res.status(400).json({ success: false, message: 'نسبة الخصم لا يمكن أن تتجاوز -100%' });
    }

    let query = 'SELECT * FROM products WHERE 1=1';
    const params = [];

    if (target_type === 'single' || target_type === 'selected') {
      if (!product_ids || !Array.isArray(product_ids) || !product_ids.length) {
        return res.status(400).json({ success: false, message: 'يرجى تحديد المنتجات المراد تعديل أسعارها' });
      }
      query += ` AND id IN (${product_ids.map(() => '?').join(',')})`;
      params.push(...product_ids);
    } else if (target_type === 'category') {
      if (!category || category === 'all') {
        return res.status(400).json({ success: false, message: 'يرجى تحديد الفئة المطلوبة' });
      }
      query += ' AND category = ?';
      params.push(category);
    } else if (target_type === 'department') {
      if (!department || department === 'all') {
        return res.status(400).json({ success: false, message: 'يرجى تحديد القسم المطلوب' });
      }
      query += ' AND department = ?';
      params.push(department);
    }

    const targetProducts = await db.allAsync(query, params);
    if (!targetProducts.length) {
      return res.status(400).json({ success: false, message: 'لم يتم العثور على منتجات مطابقة للتعديل' });
    }

    const batchId = `BATCH-${Date.now()}`;
    const roundPrice = (price) => {
      if (rounding === 'integer') return Math.round(price);
      if (rounding === 'round_5') return Math.round(price / 5) * 5;
      if (rounding === 'round_10') return Math.round(price / 10) * 10;
      return Math.round(price * 100) / 100;
    };

    const calculateNewPrice = (oldPrice) => {
      let p = oldPrice;
      if (adjustment_method === 'percentage') {
        p = oldPrice + (oldPrice * (val / 100));
      } else if (adjustment_method === 'fixed') {
        p = oldPrice + val;
      } else if (adjustment_method === 'set_price') {
        p = val;
      }
      return Math.max(0, roundPrice(p));
    };

    const updatedList = await db.runInTransaction(async (tx) => {
      const updates = [];
      for (const prod of targetProducts) {
        const oldRetail = Number(prod.unit_price) || 0;
        const oldWholesale = Number(prod.wholesale_price && prod.wholesale_price > 0 ? prod.wholesale_price : prod.unit_price);

        let newRetail = oldRetail;
        let newWholesale = oldWholesale;

        if (apply_to === 'retail' || apply_to === 'both') {
          newRetail = calculateNewPrice(oldRetail);
        }
        if (apply_to === 'wholesale' || apply_to === 'both') {
          newWholesale = calculateNewPrice(oldWholesale);
        }

        await tx.runAsync(
          'UPDATE products SET unit_price = ?, wholesale_price = ? WHERE id = ?',
          [newRetail, newWholesale, prod.id]
        );

        await tx.runAsync(`
          INSERT INTO product_price_history
          (product_id, old_retail_price, new_retail_price, old_wholesale_price, new_wholesale_price, change_type, adjustment_method, change_value, reason, user_id, user_name, batch_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          prod.id,
          oldRetail,
          newRetail,
          oldWholesale,
          newWholesale,
          target_type,
          adjustment_method,
          val,
          reason || 'تعديل أسعار جماعي',
          req.user?.id || null,
          req.user?.name || 'المدير العام',
          batchId
        ]);

        updates.push({ id: prod.id, name: prod.name, oldRetail, newRetail, oldWholesale, newWholesale });
      }
      return updates;
    });

    res.json({
      success: true,
      message: `تم تحديث أسعار ${updatedList.length} منتج بنجاح`,
      batch_id: batchId,
      updated_count: updatedList.length,
      updated_products: updatedList
    });
  } catch (err) {
    console.error('Error in bulk price update:', err);
    res.status(500).json({ success: false, message: 'فشل في تحديث الأسعار الجماعي' });
  }
});

// GET /api/products/price-history (Admin or authorized)
router.get('/price-history', verifyToken, requireAdminOrPermission('products', 'reports'), async (req, res) => {
  try {
    const { product_id, batch_id, limit = 150 } = req.query;
    let query = `
      SELECT h.*, p.name as product_name, p.code as product_code, p.category as product_category
      FROM product_price_history h
      JOIN products p ON h.product_id = p.id
      WHERE 1=1
    `;
    const params = [];

    if (product_id) {
      query += ' AND h.product_id = ?';
      params.push(product_id);
    }
    if (batch_id) {
      query += ' AND h.batch_id = ?';
      params.push(batch_id);
    }

    query += ' ORDER BY h.created_at DESC, h.id DESC LIMIT ?';
    params.push(Number(limit));

    const history = await db.allAsync(query, params);
    res.json({ success: true, history });
  } catch (err) {
    console.error('Error fetching price history:', err);
    res.status(500).json({ success: false, message: 'فشل في جلب سجل تعديلات الأسعار' });
  }
});

// PUT /api/products/:id/discount (Admin sets temporary promotion)
router.put('/:id/discount', verifyToken, requireAdmin, async (req, res) => {
  const { discount_type, discount_value, discount_end_date } = req.body;
  const productId = req.params.id;

  try {
    await db.runAsync(
      `UPDATE products 
       SET discount_type = ?, discount_value = ?, discount_end_date = ?
       WHERE id = ?`,
      [
        discount_type || null,
        Number(discount_value) || 0,
        discount_end_date || null,
        productId
      ]
    );

    const updated = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    res.json({ success: true, message: 'تم تحديث خصم المنتج بنجاح', product: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تحديث الخصم' });
  }
});

// GET /api/products/:id/serials (Get all serials for a product with optional status / warehouse filter)
router.get('/:id/serials', verifyToken, requireAdminOrPermission('products', 'side-warehouse', 'inventory-audit', 'returns', 'purchases', 'purchase-returns', 'sales'), async (req, res) => {
  const productId = req.params.id;
  const { status, warehouse } = req.query;
  try {
    const userPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    const canViewCustomerSales = req.user.role === 'admin' || ['all-invoices', 'customers', 'returns', 'purchases', 'sales'].some(p => userPerms.includes(p));
    let query = `
      SELECT ps.*
             ${canViewCustomerSales ? ', inv.invoice_number as sold_invoice_number, c.name as customer_name' : ''}
      FROM product_serials ps
      LEFT JOIN invoices inv ON ps.sold_invoice_id = inv.id
      LEFT JOIN customers c ON inv.customer_id = c.id
      WHERE ps.product_id = ?
    `;
    const params = [productId];

    if (status) {
      query += ` AND ps.status = ?`;
      params.push(status);
    }
    if (warehouse) {
      if (warehouse === 'main') {
        query += ` AND (ps.warehouse = 'main' OR ps.warehouse IS NULL)`;
      } else {
        query += ` AND ps.warehouse = ?`;
        params.push(warehouse);
      }
    }

    query += ` ORDER BY ps.id ASC`;

    const serials = await db.allAsync(query, params);

    res.json({ success: true, serials });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب سيريالات المنتج' });
  }
});

// DELETE /api/products/:id (Admin or action token)
router.delete('/:id', verifyToken, requireProductsManage, requireProductAction, async (req, res) => {
  const productId = req.params.id;
  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود أو تم حذفه مسبقاً' });
    }

    // 1. Check sales invoices
    const invoiceCount = await db.getAsync('SELECT COUNT(*) as count FROM invoice_items WHERE product_id = ?', [productId]);
    if (invoiceCount && invoiceCount.count > 0) {
      return res.status(400).json({
        success: false,
        canDeactivate: true,
        message: `لا يمكن حذف الصنف (${product.name}) لارتباطه بعدد (${invoiceCount.count}) فاتورة بيع سابقة. يمكنك إلغاء تفعيله أو إيقافه بدلاً من حذفه للحفاظ على الحسابات.`
      });
    }

    // 2. Check purchase bills
    const purchaseCount = await db.getAsync('SELECT COUNT(*) as count FROM purchase_items WHERE product_id = ?', [productId]);
    if (purchaseCount && purchaseCount.count > 0) {
      return res.status(400).json({
        success: false,
        canDeactivate: true,
        message: `لا يمكن حذف الصنف (${product.name}) لارتباطه بعدد (${purchaseCount.count}) فاتورة مشتريات سابقة. يمكنك إلغاء تفعيله بدلاً من حذفه.`
      });
    }

    // 3. Check returns
    try {
      const returnCount = await db.getAsync('SELECT COUNT(*) as count FROM return_items WHERE product_id = ?', [productId]);
      if (returnCount && returnCount.count > 0) {
        return res.status(400).json({
          success: false,
          canDeactivate: true,
          message: `لا يمكن حذف الصنف (${product.name}) لارتباطه بسجلات مرتجعات سابقة.`
        });
      }
    } catch (e) {}

    // 3b. Check purchase returns
    const prCount = await db.getAsync('SELECT COUNT(*) as count FROM purchase_return_items WHERE product_id = ?', [productId]);
    if (prCount && prCount.count > 0) {
      return res.status(400).json({
        success: false,
        canDeactivate: true,
        message: `لا يمكن حذف الصنف (${product.name}) لارتباطه بسجلات مرتجع مشتريات.`
      });
    }

    // 4. Check if item is inside another bundle
    const bundleUsage = await db.getAsync('SELECT COUNT(*) as count FROM product_bundle_items WHERE product_id = ? AND bundle_id != ?', [productId, productId]);
    if (bundleUsage && bundleUsage.count > 0) {
      return res.status(400).json({
        success: false,
        message: `لا يمكن حذف هذا الصنف لأنه مدرج كعنصر مكوّن داخل باقة/سلة أخرى. يرجى تعديل الباقة وحذفه منها أولاً.`
      });
    }

    // 5. Check if currently assigned in an unsettled trip
    const tripCheck = await db.getAsync(`
      SELECT COUNT(*) as count 
      FROM trip_items ti 
      JOIN trips t ON ti.trip_id = t.id 
      WHERE ti.product_id = ? AND t.status NOT IN ('settled', 'confirmed')
    `, [productId]);
    if (tripCheck && tripCheck.count > 0) {
      return res.status(400).json({
        success: false,
        message: `لا يمكن حذف الصنف (${product.name}) لأنه محمل حالياً في عهدة أمر شغل نشط.`
      });
    }

    // Clean up dependent child records & delete inside transaction
    await db.runInTransaction(async (tx) => {
      await tx.runAsync('DELETE FROM product_bundle_items WHERE bundle_id = ? OR product_id = ?', [productId, productId]);
      await tx.runAsync('DELETE FROM product_price_history WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM product_serials WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM customer_offer_items WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM inventory_audit_items WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM inventory_transfers WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM stock_requests WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM side_warehouse_stock WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM trip_items WHERE product_id = ?', [productId]);
      await tx.runAsync('DELETE FROM products WHERE id = ?', [productId]);
    });

    res.json({ success: true, message: 'تم حذف المنتج وكافة ملحقاته بنجاح' });
  } catch (err) {
    console.error('Error deleting product:', err);
    res.status(500).json({ success: false, message: 'خطأ في حذف المنتج: ' + (err.message || 'خطأ غير متوقع') });
  }
});

// POST /api/products/:id/adjust-stock (Admin only)
router.post('/:id/adjust-stock', verifyToken, requireAdmin, async (req, res) => {
  const { adjustment, reason, warehouse = 'main', side_warehouse_id } = req.body; // adjustment can be positive or negative
  const productId = req.params.id;
  const adj = Number(adjustment);

  if (adjustment === undefined || !Number.isFinite(adj) || !Number.isInteger(adj) || adj === 0) {
    return res.status(400).json({ success: false, message: 'مقدار التعديل يجب أن يكون عدداً صحيحاً غير صفري' });
  }

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const targetWh = warehouse === 'side' ? 'side' : 'main';
    await db.runInTransaction(async (tx) => {
      let targetVehicleId = null;
      if (targetWh === 'main') {
        const upd = await tx.runAsync(
          'UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ? AND stock_quantity + ? >= 0',
          [adj, productId, adj]
        );
        if (!upd || upd.changes !== 1) {
          const err = new Error('الكمية المطلوبة تتجاوز الرصيد المتاح');
          err.status = 400;
          throw err;
        }
      } else {
        targetVehicleId = await resolveSideVehicleId(side_warehouse_id, tx);
        await adjustVehicleProductStock(targetVehicleId, productId, adj, tx);
      }

      const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const randNum = Math.floor(1000 + Math.random() * 9000);
      await tx.runAsync(`
        INSERT INTO inventory_transfers 
        (transfer_number, product_id, from_warehouse, to_warehouse, quantity, transfer_type, side_warehouse_id, notes, user_id)
        VALUES (?, ?, ?, ?, ?, 'adjustment', ?, ?, ?)
      `, [
        `ADJ-${dateStr}-${randNum}`, 
        productId, 
        adj < 0 ? targetWh : 'adjustment', 
        adj > 0 ? targetWh : 'adjustment', 
        Math.abs(adj), 
        targetVehicleId,
        reason || 'تسوية رصيد', 
        req.user.id
      ]);
    });

    const updated = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    res.json({ success: true, message: `تم تعديل رصيد ${targetWh === 'main' ? 'المقر الرئيسي' : 'المخزن الجانبي'} بنجاح`, product: updated });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: safeErrorMessage(err, 'خطأ في تعديل الرصيد') });
  }
});


// GET /api/products/serial-lookup/:serial - Fast lookup for cashier / returns
router.get('/serial-lookup/:serial', verifyToken, requireAdminOrPermission('products', 'side-warehouse', 'inventory-audit', 'returns', 'purchases', 'purchase-returns', 'sales'), async (req, res) => {
  try {
    const serial = (req.params.serial || '').trim();
    if (!serial) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال رقم السيريال' });
    }

    const userPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    const canViewCustomerSales = req.user.role === 'admin' || ['all-invoices', 'customers', 'returns', 'purchases', 'sales'].some(p => userPerms.includes(p));

    const serialRecord = await db.getAsync(`
      SELECT ps.*, 
             p.name as product_name, p.code as product_code, p.unit_price, p.stock_quantity, p.side_stock_quantity, p.has_serial
             ${canViewCustomerSales ? ', inv.invoice_number as sold_invoice_number, inv.created_at as sold_at, c.name as customer_name' : ''}
      FROM product_serials ps
      JOIN products p ON ps.product_id = p.id
      LEFT JOIN invoices inv ON ps.sold_invoice_id = inv.id
      LEFT JOIN customers c ON inv.customer_id = c.id
      WHERE ps.serial_number = ?
    `, [serial]);

    if (!serialRecord) {
      return res.status(404).json({ success: false, message: 'السيريال غير موجود بالنظام' });
    }

    res.json({ success: true, serial: serialRecord });
  } catch (err) {
    console.error('Serial lookup error:', err);
    res.status(500).json({ success: false, message: 'خطأ أثناء البحث عن السيريال' });
  }
});

// Helper: Calculate EAN-13 checksum
function computeEAN13(base12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = parseInt(base12[i], 10) || 0;
    sum += (i % 2 === 0) ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${base12}${check}`;
}

async function getNextUniqueBarcode(excludeSet = new Set(), executor = db) {
  for (let attempt = 0; attempt < 80; attempt++) {
    // Prefix 200 (internal store) + 9 cryptographically random digits
    const randPart = crypto.randomInt(100000000, 1000000000).toString();
    const candidate12 = `200${randPart}`;
    const candidate13 = computeEAN13(candidate12);

    if (excludeSet.has(candidate13)) continue;
    const exists = await executor.getAsync('SELECT id FROM products WHERE barcode = ?', [candidate13]);
    if (!exists) {
      excludeSet.add(candidate13);
      return candidate13;
    }
  }
  // Collision-safe fallback
  for (let i = 0; i < 20; i++) {
    const ts = `${Date.now()}${crypto.randomInt(100, 999)}`.slice(-9);
    const candidate13 = computeEAN13(`200${ts}`);
    if (!excludeSet.has(candidate13)) {
      const exists = await executor.getAsync('SELECT id FROM products WHERE barcode = ?', [candidate13]);
      if (!exists) {
        excludeSet.add(candidate13);
        return candidate13;
      }
    }
  }
  throw new Error('تعذر توليد باركود فريد، يرجى المحاولة مرة أخرى');
}

// GET /api/products/generate-barcode - Generate a guaranteed unique 13-digit barcode (uncached)
router.get('/generate-barcode', verifyToken, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    const rawExclude = req.query.exclude ? String(req.query.exclude) : '';
    const excludeSet = new Set(
      rawExclude.split(',').map(s => s.trim()).filter(Boolean)
    );
    const barcode = await getNextUniqueBarcode(excludeSet, db);
    res.json({ success: true, barcode });
  } catch (err) {
    console.error('Barcode generation error:', err);
    res.status(500).json({ success: false, message: 'فشل في توليد الباركود' });
  }
});

// POST /api/products/batch-generate-barcodes - Generate unique barcodes for missing/duplicated or all products/services/bundles
router.post('/batch-generate-barcodes', verifyToken, requireAdminOrPermission('products', 'barcode-print'), async (req, res) => {
  try {
    const body = req.body || {};
    const regenerateAll = body.mode === 'all' || body.overwrite_all === true;

    const resultSummary = await db.runInTransaction(async (tx) => {
      const allProducts = await tx.allAsync(
        'SELECT id, name, code, item_type, barcode FROM products ORDER BY id ASC'
      );

      if (!allProducts || allProducts.length === 0) {
        return { updatedCount: 0, totalCount: 0, missingCount: 0, deduplicatedCount: 0 };
      }

      const usedSet = new Set();
      const targets = [];
      let missingCount = 0;
      let deduplicatedCount = 0;

      if (regenerateAll) {
        for (const prod of allProducts) {
          if (prod.barcode && String(prod.barcode).trim()) {
            usedSet.add(String(prod.barcode).trim());
          }
          targets.push(prod);
        }
      } else {
        for (const prod of allProducts) {
          const clean = prod.barcode ? String(prod.barcode).trim() : '';
          if (!clean) {
            missingCount++;
            targets.push(prod);
          } else if (usedSet.has(clean)) {
            // Repair previously duplicated barcode so every item has a distinct barcode
            deduplicatedCount++;
            targets.push(prod);
          } else {
            usedSet.add(clean);
          }
        }
      }

      let updatedCount = 0;
      for (const prod of targets) {
        const nextBarcode = await getNextUniqueBarcode(usedSet, tx);
        await tx.runAsync('UPDATE products SET barcode = ? WHERE id = ?', [nextBarcode, prod.id]);
        updatedCount++;
      }

      return {
        updatedCount,
        totalCount: allProducts.length,
        missingCount,
        deduplicatedCount
      };
    });

    if (resultSummary.updatedCount === 0) {
      return res.json({
        success: true,
        message: 'جميع المنتجات والخدمات والسلات تملك باركودات فريدة بالفعل',
        count: 0,
        ...resultSummary
      });
    }

    const msg = regenerateAll
      ? `تم توليد باركود جديد ومختلف لجميع الأصناف والخدمات والسلات (${resultSummary.updatedCount} صنف) بنجاح`
      : `تم توليد باركود فريد لـ ${resultSummary.updatedCount} صنف${resultSummary.deduplicatedCount > 0 ? ` (منها ${resultSummary.deduplicatedCount} معالجة تكرار)` : ''}`;

    res.json({
      success: true,
      message: msg,
      count: resultSummary.updatedCount,
      ...resultSummary
    });
  } catch (err) {
    console.error('Batch barcode generation error:', err);
    res.status(500).json({ success: false, message: 'فشل في التوليد الجماعي للباركود' });
  }
});

module.exports = router;

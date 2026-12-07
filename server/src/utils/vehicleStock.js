const { db } = require('../config/db');

/**
 * Recomputes products.side_stock_quantity as the exact sum across all side vehicles.
 */
async function syncProductSideStockTotal(executor, productId) {
  const exec = executor || db;
  const row = await exec.getAsync(
    'SELECT COALESCE(SUM(quantity), 0) as total FROM side_warehouse_stock WHERE product_id = ?',
    [productId]
  );
  const total = Math.max(0, Number(row?.total) || 0);
  await exec.runAsync('UPDATE products SET side_stock_quantity = ? WHERE id = ?', [total, productId]);
  return total;
}

/**
 * Resolves a side vehicle ID, falling back to the first active vehicle in side_warehouses.
 */
async function resolveSideVehicleId(requestedVehicleId, executor) {
  const exec = executor || db;
  if (requestedVehicleId !== undefined && requestedVehicleId !== null && requestedVehicleId !== '') {
    const parsedId = Number(requestedVehicleId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      const err = new Error('معرّف العربية / المخزن الجانبي غير صالح');
      err.status = 400;
      throw err;
    }
    const v = await exec.getAsync('SELECT id FROM side_warehouses WHERE id = ?', [parsedId]);
    if (!v) {
      const err = new Error('العربية / المخزن الجانبي المحدد غير موجود');
      err.status = 404;
      throw err;
    }
    return v.id;
  }
  const first = await exec.getAsync('SELECT id FROM side_warehouses ORDER BY is_active DESC, id ASC LIMIT 1');
  if (first) return first.id;

  const ins = await exec.runAsync(
    "INSERT INTO side_warehouses (name, plate_number, driver_name, notes, is_active) VALUES ('عربية التوزيع 1', '', '', 'المخزن الجانبي الافتراضي', 1)"
  );
  return ins.lastID;
}

/**
 * Gets available stock for a product inside a specific side vehicle.
 */
async function getVehicleProductQty(vehicleId, productId, executor) {
  const exec = executor || db;
  const row = await exec.getAsync(
    'SELECT quantity FROM side_warehouse_stock WHERE warehouse_id = ? AND product_id = ?',
    [Number(vehicleId), Number(productId)]
  );
  return Math.max(0, Number(row?.quantity) || 0);
}

/**
 * Adds (delta > 0) or deducts (delta < 0) stock in a specific side vehicle and syncs products.side_stock_quantity.
 */
async function adjustVehicleProductStock(vehicleId, productId, delta, executor) {
  const exec = executor || db;
  const vId = Number(vehicleId);
  const pId = Number(productId);
  const current = await getVehicleProductQty(vId, pId, exec);
  const nextQty = current + Number(delta);
  if (nextQty < 0) {
    throw new Error(`الرصيد المتاح بالعربية (${current}) غير كافٍ للكمية المطلوبة (${Math.abs(delta)})`);
  }
  await exec.runAsync(
    `INSERT INTO side_warehouse_stock (warehouse_id, product_id, quantity, updated_at)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = excluded.quantity, updated_at = CURRENT_TIMESTAMP`,
    [vId, pId, nextQty]
  );
  await syncProductSideStockTotal(exec, pId);
  return nextQty;
}

/**
 * Computes required physical product quantities (expanding bundles) vs current vehicle stock
 * and returns items where vehicle_qty < required_qty.
 */
async function computeVehicleStockShortages({ vehicleId, pendingInvoicePayload = null, extraItems = [], executor = null }) {
  const exec = executor || db;
  if (!vehicleId) return { shortages: [], requiredItems: [] };

  let parsedPayload = pendingInvoicePayload;
  if (typeof parsedPayload === 'string' && parsedPayload.trim()) {
    try {
      parsedPayload = JSON.parse(parsedPayload);
    } catch (_) {
      parsedPayload = null;
    }
  }

  const rawItems = [
    ...(Array.isArray(parsedPayload?.items) ? parsedPayload.items : []),
    ...(Array.isArray(extraItems) ? extraItems.filter(it => !it.from_invoice) : [])
  ];

  const requiredMap = new Map();
  const prodCache = new Map();

  const getProd = async (pid) => {
    const id = Number(pid);
    if (prodCache.has(id)) return prodCache.get(id);
    const p = await exec.getAsync(
      'SELECT id, name, code, unit, has_serial, item_type, stock_quantity FROM products WHERE id = ?',
      [id]
    );
    if (p) prodCache.set(id, p);
    return p;
  };

  for (const item of rawItems) {
    const pid = Number(item?.product_id);
    const qty = Number(item?.quantity) || 0;
    if (!pid || qty <= 0) continue;

    const prod = await getProd(pid);
    if (!prod || prod.item_type === 'service') continue;

    if (prod.item_type === 'bundle') {
      const comps = await exec.allAsync(
        `SELECT bi.product_id, bi.quantity as bundle_qty, p.name, p.code, p.unit, p.has_serial, p.item_type, p.stock_quantity
         FROM product_bundle_items bi
         JOIN products p ON bi.product_id = p.id
         WHERE bi.bundle_id = ?`,
        [pid]
      );
      for (const comp of comps || []) {
        if (comp.item_type === 'service') continue;
        const cId = Number(comp.product_id);
        prodCache.set(cId, comp);
        const addQty = (Number(comp.bundle_qty) || 1) * qty;
        requiredMap.set(cId, (requiredMap.get(cId) || 0) + addQty);
      }
    } else {
      requiredMap.set(pid, (requiredMap.get(pid) || 0) + qty);
    }
  }

  const requiredItems = [];
  const shortages = [];

  for (const [productId, requiredQty] of requiredMap.entries()) {
    const prod = prodCache.get(productId);
    const vehicleQty = await getVehicleProductQty(vehicleId, productId, exec);
    const mainStockQty = Math.max(0, Number(prod?.stock_quantity) || 0);
    const shortageQty = Math.max(0, requiredQty - vehicleQty);
    const entry = {
      product_id: productId,
      product_name: prod?.name || `صنف #${productId}`,
      product_code: prod?.code || '',
      unit: prod?.unit || 'قطعة',
      has_serial: Number(prod?.has_serial || 0),
      required_qty: requiredQty,
      vehicle_qty: vehicleQty,
      shortage_qty: shortageQty,
      main_stock_qty: mainStockQty
    };
    requiredItems.push(entry);
    if (shortageQty > 0) {
      shortages.push(entry);
    }
  }

  return { shortages, requiredItems };
}

module.exports = {
  syncProductSideStockTotal,
  resolveSideVehicleId,
  getVehicleProductQty,
  adjustVehicleProductStock,
  computeVehicleStockShortages
};

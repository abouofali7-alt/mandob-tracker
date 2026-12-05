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

module.exports = {
  syncProductSideStockTotal,
  resolveSideVehicleId,
  getVehicleProductQty,
  adjustVehicleProductStock
};

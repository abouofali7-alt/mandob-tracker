/**
 * Database reset.
 *
 * The reset only clears operational data (invoices, trips, custody, attendance, cash movement,
 * transfers, requests...). Master data — users, employees, products and their serials, customers,
 * suppliers, partners, warehouses, settings and holidays — is kept, so the business can start a
 * new period without re-entering its catalogue.
 *
 * A full JSON export is always produced before anything is deleted.
 */

const WIPE_TABLES = [
  'invoice_items',
  'invoices',
  'return_items',
  'returns',
  'discount_requests',
  'customer_offer_items',
  'customer_offers',
  'customer_promotions',
  'customer_payments',
  'trip_items',
  'trip_reps',
  'trip_customers',
  'trips',
  'location_logs',
  'status_change_logs',
  'employee_attendance',
  'employee_deductions',
  'employee_commissions',
  'employee_advances',
  'employee_advance_requests',
  'employee_leaves',
  'employee_salary_settlements',
  'overtime_requests',
  'cash_drawer_transactions',
  'inventory_transfers',
  'inventory_audit_items',
  'inventory_audits',
  'stock_requests',
  'purchase_items',
  'purchase_returns',
  'purchase_return_items',
  'purchases',
  'supplier_payments',
  'expenses',
  'rep_expense_requests',
  'safe_transfers',
  'partner_transactions',
  'piece_rate_payouts',
  'manager_action_requests',
  'idempotency_keys',
  'password_reset_requests'
];

const KEEP_TABLES = [
  'users',
  'user_biometrics',
  'webauthn_challenges',
  'system_settings',
  'cash_drawer_settings',
  'categories',
  'products',
  'product_bundle_items',
  'product_serials',
  'product_price_history',
  'customers',
  'customer_locations',
  'employees',
  'partners',
  'suppliers',
  'supplier_locations',
  'side_warehouses',
  'main_safe',
  'company_holidays',
  'workday_decisions'
];

async function exportDatabase(db) {
  const tables = await db.allAsync(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );

  const dump = {
    exported_at: new Date().toISOString(),
    schema_version: null,
    tables: {}
  };

  try {
    const versionRow = await db.getAsync("SELECT value FROM system_settings WHERE key = 'db_schema_version'");
    dump.schema_version = versionRow?.value || null;
  } catch (_) {
    // optional
  }

  for (const table of tables || []) {
    const name = table.name;
    if (!/^[a-z_][a-z0-9_]*$/i.test(name)) continue;
    try {
      dump.tables[name] = await db.allAsync(`SELECT * FROM ${name}`);
    } catch (err) {
      dump.tables[name] = { error: err.message };
    }
  }

  return dump;
}

async function wipeOperationalData(db) {
  const deleted = {};
  const skipped = [];

  for (const table of WIPE_TABLES) {
    try {
      const result = await db.runAsync(`DELETE FROM ${table}`);
      deleted[table] = Number(result?.changes || 0);
    } catch (err) {
      // the table may not exist in this installation
      skipped.push(table);
    }
  }

  const sideEffects = { serials_restored: 0, vehicle_stock_cleared: 0, safe_balance_reset: false };

  try {
    const serials = await db.runAsync(
      `UPDATE product_serials
       SET status = 'in_stock', sold_invoice_id = NULL, used_trip_id = NULL,
           warehouse = 'main', side_warehouse_id = NULL
       WHERE status IS NOT NULL AND status != 'in_stock'`
    );
    sideEffects.serials_restored = Number(serials?.changes || 0);
  } catch (_) {}

  try {
    await db.runAsync('UPDATE products SET side_stock_quantity = 0');
  } catch (_) {}

  try {
    const veh = await db.runAsync('DELETE FROM side_warehouse_stock');
    sideEffects.vehicle_stock_cleared = Number(veh?.changes || 0);
  } catch (_) {}

  try {
    await db.runAsync('UPDATE main_safe SET balance = 0, last_updated = CURRENT_TIMESTAMP WHERE id = 1');
    sideEffects.safe_balance_reset = true;
  } catch (_) {}

  try {
    await db.runAsync('DELETE FROM sqlite_sequence WHERE name IN (' + WIPE_TABLES.map(() => '?').join(',') + ')', WIPE_TABLES);
  } catch (_) {}

  return { deleted, skipped, side_effects: sideEffects };
}

module.exports = { WIPE_TABLES, KEEP_TABLES, exportDatabase, wipeOperationalData };

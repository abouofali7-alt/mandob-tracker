const test = require('node:test');
const assert = require('node:assert/strict');

const { prepareTestDb } = require('./helpers/test-db');
const { db, initDB } = prepareTestDb('database-reset');

const { exportDatabase, wipeOperationalData } = require('../src/utils/databaseReset');

let productId;
let customerId;

async function count(table) {
  const row = await db.getAsync(`SELECT COUNT(*) AS c FROM ${table}`);
  return Number(row?.c || 0);
}

test.before(async () => {
  await initDB();

  const product = await db.runAsync(
    `INSERT INTO products (name, code, unit_price, stock_quantity, has_serial, item_type)
     VALUES ('صنف إعادة', 'RST-1', 50, 20, 0, 'product')`
  );
  productId = product.lastID;

  const customer = await db.runAsync("INSERT INTO customers (name, phone) VALUES ('عميل إعادة', '0100')");
  customerId = customer.lastID;

  await db.runAsync(
    `INSERT INTO trips (rep_id, status, order_type, category) VALUES (1, 'settled', 'products', 'maintenance')`
  );
  const tripRow = await db.getAsync('SELECT id FROM trips ORDER BY id DESC LIMIT 1');
  await db.runAsync(
    `INSERT INTO invoices (invoice_number, trip_id, rep_id, customer_id, total_amount, paid_amount, remaining_amount, payment_method)
     VALUES ('INV-RST-1', ?, 1, ?, 100, 100, 0, 'cash')`,
    [tripRow.id, customerId]
  );
  const employee = await db.runAsync(
    `INSERT INTO employees (code, name, national_id, job_title, salary_type, basic_salary, allowed_leave_days, status)
     VALUES ('EMP-RST-1', 'موظف إعادة', '29001011555001', 'فني', 'salary', 3000, 21, 'active')`
  );
  await db.runAsync(
    `INSERT INTO employee_attendance (employee_id, user_id, attendance_date, clock_in, status)
     VALUES (?, 1, '2026-12-01', '2026-12-01 09:00:00', 'present')`,
    [employee.lastID]
  );
});

test('the backup contains every table with its rows', async () => {
  const dump = await exportDatabase(db);

  assert.ok(dump.tables.products, 'products must be exported');
  assert.ok(Array.isArray(dump.tables.products));
  assert.ok(dump.tables.products.length >= 1);
  assert.ok(dump.tables.invoices.length >= 1);
  assert.ok(dump.exported_at);
});

test('wiping removes operational rows and keeps master data', async () => {
  const invoicesBefore = await count('invoices');
  assert.ok(invoicesBefore >= 1);

  const result = await wipeOperationalData(db);

  assert.equal(await count('invoices'), 0, 'invoices are gone');
  assert.equal(await count('trips'), 0, 'trips are gone');
  assert.equal(await count('employee_attendance'), 0, 'attendance is gone');

  assert.ok(await count('products') >= 1, 'products stay');
  assert.ok(await count('customers') >= 1, 'customers stay');
  assert.ok(await count('users') >= 1, 'users stay');

  assert.ok(result.deleted.invoices >= 1);
  assert.ok(Array.isArray(result.skipped));
});

test('the product catalogue keeps its identifiers after the wipe', async () => {
  const product = await db.getAsync('SELECT id, code, stock_quantity FROM products WHERE id = ?', [productId]);
  assert.ok(product, 'the product still exists');
  assert.equal(product.code, 'RST-1');
});

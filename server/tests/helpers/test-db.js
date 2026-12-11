/**
 * Creates a throwaway SQLite database for a test file.
 *
 * Must be called before requiring anything that loads src/config/db.js, because the driver is
 * chosen from the environment when that module is first evaluated.
 */
const os = require('os');
const fs = require('fs');
const path = require('path');

function prepareTestDb(label = 'test') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `mandob-${label}-`));
  const dbPath = path.join(dir, 'test.db');

  process.env.LOCAL_SQLITE_PATH = dbPath;
  process.env.USE_LOCAL_SQLITE = 'true';
  process.env.NODE_ENV = 'test';
  process.env.TZ = 'Africa/Cairo';

  // Required after the environment is set on purpose.
  const { db, initDB } = require('../../src/config/db');

  return { db, initDB, dbPath, dir };
}

/** Minimal seed: one product at `unitPrice` with `stock` units. */
async function seedProduct(db, { code = 'TEST-P1', unitPrice = 500, stock = 10, purchasePrice = 300 } = {}) {
  const res = await db.runAsync(
    'INSERT INTO products (code, name, unit_price, stock_quantity, purchase_price) VALUES (?, ?, ?, ?, ?)',
    [code, `منتج ${code}`, unitPrice, stock, purchasePrice]
  );
  return res.lastID;
}

/** Minimal seed: one customer with an optional opening balance. */
async function seedCustomer(db, { name = 'عميل اختبار', balance = 0 } = {}) {
  const res = await db.runAsync(
    'INSERT INTO customers (name, phone, balance) VALUES (?, ?, ?)',
    [name, '01000000000', balance]
  );
  return res.lastID;
}

module.exports = { prepareTestDb, seedProduct, seedCustomer };

const test = require('node:test');
const assert = require('node:assert/strict');

const { prepareTestDb, seedProduct, seedCustomer } = require('./helpers/test-db');

const { db, initDB } = prepareTestDb('drawer');
const {
  syncHistoricalTransactionsToDrawer,
  reconcileInvoiceDrawerFlow
} = require('../src/utils/cashDrawerHelper');

let customerId;

test.before(async () => {
  await initDB();
  customerId = await seedCustomer(db, { name: 'عميل صندوق', balance: 0 });
  await seedProduct(db, { code: 'DRAWER-1' });
});

async function createInvoice({ number, paid, total, remaining, status }) {
  const res = await db.runAsync(
    `INSERT INTO invoices
       (invoice_number, trip_id, customer_id, rep_id, subtotal, total_amount, paid_amount, remaining_amount,
        payment_status, payment_method, created_at)
     VALUES (?, 0, ?, 1, ?, ?, ?, ?, ?, 'cash', '2026-12-01 10:00:00')`,
    [number, customerId, total, total, paid, remaining, status]
  );
  return res.lastID;
}

function invoiceRows(invoiceId) {
  return db.allAsync(
    "SELECT amount FROM cash_drawer_transactions WHERE reference_type = 'invoice' AND reference_id = CAST(? AS TEXT)",
    [invoiceId]
  );
}

test('a later customer payment is not counted twice', async () => {
  const invoiceId = await createInvoice({ number: 'INV-D-1', paid: 1000, total: 1000, remaining: 0, status: 'paid' });

  await syncHistoricalTransactionsToDrawer();
  let rows = await invoiceRows(invoiceId);
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].amount), 1000);

  // The customer settles 300 more on the same invoice.
  await db.runAsync(
    'INSERT INTO customer_payments (customer_id, invoice_id, amount, payment_method) VALUES (?, ?, 300, ?)',
    [customerId, invoiceId, 'cash']
  );
  await db.runAsync('UPDATE invoices SET paid_amount = 1300 WHERE id = ?', [invoiceId]);

  await reconcileInvoiceDrawerFlow(invoiceId);
  await syncHistoricalTransactionsToDrawer();

  rows = await invoiceRows(invoiceId);
  const payments = await db.getAsync(
    "SELECT COALESCE(SUM(amount), 0) AS total FROM cash_drawer_transactions WHERE reference_type = 'customer_payment'"
  );

  assert.equal(Number(rows[0].amount), 1000, 'the invoice inflow must stay at the sale amount');
  assert.equal(Number(payments.total), 300);
  assert.equal(Number(rows[0].amount) + Number(payments.total), 1300, 'the drawer must total 1300, not 1600');
});

test('reconciliation repairs a double counted row and is idempotent', async () => {
  const invoiceId = await createInvoice({ number: 'INV-D-2', paid: 800, total: 800, remaining: 0, status: 'paid' });
  await syncHistoricalTransactionsToDrawer();

  await db.runAsync(
    "UPDATE cash_drawer_transactions SET amount = 1100 WHERE reference_type = 'invoice' AND reference_id = CAST(? AS TEXT)",
    [invoiceId]
  );

  assert.equal(await reconcileInvoiceDrawerFlow(invoiceId), true);
  const rows = await invoiceRows(invoiceId);
  assert.equal(Number(rows[0].amount), 800);

  assert.equal(await reconcileInvoiceDrawerFlow(invoiceId), false, 'a second run must be a no-op');
});

test('an invoice fully covered by customer payments loses its duplicate inflow', async () => {
  const invoiceId = await createInvoice({ number: 'INV-D-3', paid: 600, total: 600, remaining: 0, status: 'paid' });
  await syncHistoricalTransactionsToDrawer();
  assert.equal((await invoiceRows(invoiceId)).length, 1);

  await db.runAsync(
    'INSERT INTO customer_payments (customer_id, invoice_id, amount, payment_method) VALUES (?, ?, 600, ?)',
    [customerId, invoiceId, 'cash']
  );
  await db.runAsync('UPDATE invoices SET paid_amount = 600 WHERE id = ?', [invoiceId]);

  await reconcileInvoiceDrawerFlow(invoiceId);
  assert.equal((await invoiceRows(invoiceId)).length, 0, 'the invoice inflow must disappear');
});

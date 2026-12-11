const test = require('node:test');
const assert = require('node:assert/strict');

const { prepareTestDb, seedProduct } = require('./helpers/test-db');

const { db, initDB } = prepareTestDb('pricing');
const { validateAndPrepareDirectInvoice } = require('../src/utils/directInvoiceHelper');

let productId;

test.before(async () => {
  await initDB();
  productId = await seedProduct(db, { unitPrice: 500, stock: 10 });
});

function buildBody(extra = {}) {
  return {
    items: [{ product_id: productId, quantity: 1, unit_price: 1 }],
    payment_method: 'cash',
    defer_stock_check: true,
    ...extra
  };
}

test('admin at the POS may still override the price', async () => {
  const res = await validateAndPrepareDirectInvoice({
    reqUser: { id: 1, role: 'admin' },
    body: buildBody()
  });
  assert.equal(res.earlyResponse, undefined);
  assert.equal(res.prepared.validatedItems[0].unit_price, 1);
});

test('deferred work-order commit re-prices from the catalog', async () => {
  const res = await validateAndPrepareDirectInvoice({
    reqUser: { id: 1, role: 'admin' },
    body: buildBody(),
    enforceCatalogPricing: true
  });
  assert.equal(res.earlyResponse, undefined);
  assert.equal(res.prepared.validatedItems[0].unit_price, 500);
});

test('deferred commit rejects a discount without an approved request', async () => {
  const res = await validateAndPrepareDirectInvoice({
    reqUser: { id: 1, role: 'admin' },
    body: buildBody({ discount_amount: 100 }),
    enforceCatalogPricing: true
  });
  assert.equal(res.earlyResponse.status, 403);
  assert.equal(res.earlyResponse.body.require_discount_approval, true);
});

test('a rep at the POS is always priced from the catalog', async () => {
  const res = await validateAndPrepareDirectInvoice({
    reqUser: { id: 2, role: 'rep' },
    body: buildBody()
  });
  assert.equal(res.earlyResponse, undefined);
  assert.equal(res.prepared.validatedItems[0].unit_price, 500);
});

test('an approved discount request is honoured and capped', async () => {
  const customer = await db.getAsync("SELECT id FROM customers WHERE name = 'عميل نقدي عام'");
  const request = await db.runAsync(
    `INSERT INTO discount_requests (rep_id, customer_id, subtotal, requested_discount, approved_discount, status, reason)
     VALUES (2, ?, 500, 100, 100, 'approved', 'اختبار')`,
    [customer.id]
  );

  const allowed = await validateAndPrepareDirectInvoice({
    reqUser: { id: 2, role: 'rep' },
    body: buildBody({ customer_id: customer.id, discount_amount: 100, discount_request_id: request.lastID })
  });
  assert.equal(allowed.earlyResponse, undefined);
  assert.equal(allowed.prepared.appliedDiscount, 100);
  assert.equal(allowed.prepared.netTotal, 400);

  const tooMuch = await validateAndPrepareDirectInvoice({
    reqUser: { id: 2, role: 'rep' },
    body: buildBody({ customer_id: customer.id, discount_amount: 250, discount_request_id: request.lastID })
  });
  assert.equal(tooMuch.earlyResponse.status, 403);
});

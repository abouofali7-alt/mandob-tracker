const test = require('node:test');
const assert = require('node:assert/strict');

const { prepareTestDb, seedProduct } = require('./helpers/test-db');

const { db, initDB } = prepareTestDb('api');
// Importing the server does not open a port (it only boots when run directly).
const { server } = require('../src/server');

let baseUrl;
let adminToken;

test.before(async () => {
  await initDB();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

test('protected endpoints reject anonymous requests', async () => {
  const res = await api('/api/products');
  assert.equal(res.status, 401);
});

test('repeated failed logins are rate limited', async () => {
  for (let i = 0; i < 20; i += 1) {
    const attempt = await api('/api/auth/login', { method: 'POST', body: { username: 'ghost', password: 'wrong' } });
    assert.equal(attempt.status, 401);
  }
  const blocked = await api('/api/auth/login', { method: 'POST', body: { username: 'ghost', password: 'wrong' } });
  assert.equal(blocked.status, 429);
});

test('the seeded admin can log in and the payload carries no face photo', async () => {
  const res = await api('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  assert.equal(res.status, 200);
  assert.ok(res.json.token);
  assert.equal(res.json.user.role, 'admin');
  assert.equal(res.json.user.face_photo, undefined);
  adminToken = res.json.token;

  const me = await api('/api/auth/me', { token: adminToken });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.face_photo, undefined);
});

test('device history is redacted for anonymous visitors', async () => {
  const productId = await seedProduct(db, { code: 'DEV-API-1' });
  const trip = await db.runAsync(
    `INSERT INTO trips (rep_id, status, order_type, category, serial_number, technician_notes, cash_collected, created_at)
     VALUES (1, 'settled', 'service', 'maintenance', 'SN-API-1', 'ملاحظة فنية داخلية', 500, '2026-12-01 10:00:00')`
  );
  await db.runAsync(
    'INSERT INTO trip_items (trip_id, product_id, quantity_given, quantity_sold) VALUES (?, ?, 1, 1)',
    [trip.lastID, productId]
  );

  const res = await api('/api/trips/device-history/SN-API-1');
  assert.equal(res.status, 200);
  const row = res.json.history[0];
  assert.equal(row.technician_notes, undefined);
  assert.equal(row.cash_collected, undefined);
});

test('forgot password raises a request that the admin can resolve', async () => {
  // An unknown username must not reveal that it does not exist.
  const unknown = await api('/api/auth/forgot-password', { method: 'POST', body: { username: 'no-such-user' } });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.json.success, true);

  const created = await api('/api/auth/forgot-password', { method: 'POST', body: { username: 'rep1' } });
  assert.equal(created.status, 200);

  const summary = await api('/api/notifications/summary', { token: adminToken });
  assert.equal(summary.status, 200);
  assert.equal(summary.json.notifications.password_reset_requests.length, 1, 'the request must reach the notification centre');

  const list = await api('/api/users/password-reset-requests', { token: adminToken });
  assert.equal(list.status, 200);
  const request = list.json.requests.find((r) => r.username === 'rep1');
  assert.ok(request, 'the admin should see the pending request');

  const reset = await api(`/api/users/password-reset-requests/${request.id}/resolve`, {
    method: 'POST',
    token: adminToken,
    body: { action: 'reset', new_password: 'newpass123' }
  });
  assert.equal(reset.status, 200);

  const loginWithNew = await api('/api/auth/login', { method: 'POST', body: { username: 'rep1', password: 'newpass123' } });
  assert.equal(loginWithNew.status, 200);

  const loginWithOld = await api('/api/auth/login', { method: 'POST', body: { username: 'rep1', password: 'rep123' } });
  assert.equal(loginWithOld.status, 401);

  // The request is closed, so it disappears from the pending list.
  const listAfter = await api('/api/users/password-reset-requests', { token: adminToken });
  assert.equal(listAfter.json.requests.find((r) => r.username === 'rep1'), undefined);
});

test('a settlement that ignores custody stock is refused, then accepted', async () => {
  const productId = await seedProduct(db, { code: 'CUST-API-1', unitPrice: 100, stock: 0 });
  const trip = await db.runAsync(
    "INSERT INTO trips (rep_id, status, order_type, category, stock_source, notes) VALUES (1, 'returned', 'products', 'maintenance', 'main', 'اختبار')"
  );
  await db.runAsync(
    'INSERT INTO trip_items (trip_id, product_id, quantity_given, quantity_sold, from_invoice) VALUES (?, ?, 3, 1, 0)',
    [trip.lastID, productId]
  );

  const refused = await api(`/api/trips/${trip.lastID}/settle`, {
    method: 'POST',
    body: { returns: [], cash_collected: 0 },
    token: adminToken
  });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.incomplete_settlement, true);
  assert.equal(refused.json.undecided_items[0].product_id, productId);

  const accepted = await api(`/api/trips/${trip.lastID}/settle`, {
    method: 'POST',
    body: { returns: [{ product_id: productId, quantity_returned: 2 }], cash_collected: 0 },
    token: adminToken
  });
  assert.equal(accepted.status, 200);

  const stock = await db.getAsync('SELECT stock_quantity FROM products WHERE id = ?', [productId]);
  assert.equal(Number(stock.stock_quantity), 2);
});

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

async function api(path, { method = 'GET', body, token, headers = {} } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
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

test('issued tokens expire within a week', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' }
  });
  assert.equal(login.status, 200);

  const payload = JSON.parse(Buffer.from(login.json.token.split('.')[1], 'base64url').toString('utf8'));
  const lifetimeDays = (payload.exp - payload.iat) / 86400;
  assert.ok(lifetimeDays > 6.9 && lifetimeDays < 7.1, `expected a 7 day token, got ${lifetimeDays}`);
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

test('retrying an invoice with the same idempotency key creates one invoice', async () => {
  const productId = await seedProduct(db, { code: 'IDEM-1', unitPrice: 150, stock: 10 });
  const body = {
    items: [{ product_id: productId, quantity: 1, unit_price: 150 }],
    payment_method: 'cash'
  };
  const headers = { 'Idempotency-Key': 'smoke-idem-key-0001' };

  const first = await api('/api/invoices/direct', { method: 'POST', body, token: adminToken, headers });
  assert.ok(first.status === 200 || first.status === 201, `unexpected first status ${first.status}`);

  // Same key + same payload = a retry of the same sale, not a second sale.
  const second = await api('/api/invoices/direct', { method: 'POST', body, token: adminToken, headers });
  assert.equal(second.status, first.status);
  assert.deepEqual(second.json, first.json);

  const lines = await db.allAsync('SELECT invoice_id FROM invoice_items WHERE product_id = ?', [productId]);
  assert.equal(lines.length, 1, 'only one invoice line must exist');

  const stock = await db.getAsync('SELECT stock_quantity FROM products WHERE id = ?', [productId]);
  assert.equal(Number(stock.stock_quantity), 9, 'stock must be deducted exactly once');

  // A different key is a genuinely new sale.
  const third = await api('/api/invoices/direct', {
    method: 'POST',
    body,
    token: adminToken,
    headers: { 'Idempotency-Key': 'smoke-idem-key-0002' }
  });
  assert.ok(third.status === 200 || third.status === 201);
  const linesAfter = await db.allAsync('SELECT invoice_id FROM invoice_items WHERE product_id = ?', [productId]);
  assert.equal(linesAfter.length, 2, 'a new key must create a new invoice');
});

test('a maintenance work order advances its stage on its own', async () => {
  const customer = await db.runAsync(
    "INSERT INTO customers (name, phone, latitude, longitude) VALUES ('عميل صيانة', '0111000000', 30.1, 31.2)"
  );
  const trip = await db.runAsync(
    "INSERT INTO trips (rep_id, status, order_type, category, maintenance_status) VALUES (1, 'pending_start', 'service', 'maintenance', 'received')"
  );
  await db.runAsync(
    "INSERT INTO trip_customers (trip_id, customer_id, status) VALUES (?, ?, 'pending')",
    [trip.lastID, customer.lastID]
  );

  const stageOf = async () =>
    (await db.getAsync('SELECT maintenance_status FROM trips WHERE id = ?', [trip.lastID])).maintenance_status;

  const started = await api(`/api/trips/${trip.lastID}/start`, { method: 'POST', body: {}, token: adminToken });
  assert.equal(started.status, 200);
  assert.equal(await stageOf(), 'en_route', 'starting the trip means heading to the customer');

  const arrived = await api(`/api/trips/${trip.lastID}/arrive`, {
    method: 'POST',
    body: { customer_id: customer.lastID, lat: 30.1, lng: 31.2 },
    token: adminToken
  });
  assert.equal(arrived.status, 200);
  assert.equal(await stageOf(), 'under_inspection');

  const returned = await api(`/api/trips/${trip.lastID}/return`, { method: 'POST', body: {}, token: adminToken });
  assert.equal(returned.status, 200);
  assert.equal(await stageOf(), 'repaired');

  const settled = await api(`/api/trips/${trip.lastID}/settle`, {
    method: 'POST',
    body: { returns: [], cash_collected: 0 },
    token: adminToken
  });
  assert.equal(settled.status, 200);
  assert.equal(await stageOf(), 'delivered');
});

test('a forward-only stage endpoint moves the order exactly once', async () => {
  const trip = await db.runAsync(
    "INSERT INTO trips (rep_id, status, order_type, category, maintenance_status) VALUES (1, 'in_progress', 'service', 'maintenance', 'under_inspection')"
  );

  const stageOf = async () =>
    (await db.getAsync('SELECT maintenance_status FROM trips WHERE id = ?', [trip.lastID])).maintenance_status;

  const first = await api(`/api/trips/${trip.lastID}/stage`, {
    method: 'POST',
    body: { stage: 'in_progress' },
    token: adminToken
  });
  assert.equal(first.status, 200);
  assert.equal(first.json.changed, true);
  assert.equal(await stageOf(), 'in_progress');

  // Repeating it, or asking for an earlier stage, must change nothing.
  const again = await api(`/api/trips/${trip.lastID}/stage`, {
    method: 'POST',
    body: { stage: 'in_progress' },
    token: adminToken
  });
  assert.equal(again.json.changed, false);

  const backwards = await api(`/api/trips/${trip.lastID}/stage`, {
    method: 'POST',
    body: { stage: 'en_route' },
    token: adminToken
  });
  assert.equal(backwards.json.changed, false);
  assert.equal(await stageOf(), 'in_progress');

  // Leave no in-progress trip behind for the remaining tests.
  await db.runAsync("UPDATE trips SET status = 'settled' WHERE id = ?", [trip.lastID]);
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

test('payroll is computed from the records, not from the client', async () => {
  const emp = await db.runAsync(
    "INSERT INTO employees (code, name, national_id, job_title, salary_type, basic_salary, allowed_leave_days, status) VALUES ('EMP-PAY-1','موظف راتب','29001011234001','فني','salary',3000,21,'active')"
  );
  const employeeId = emp.lastID;

  await db.runAsync(
    `INSERT INTO employee_commissions (employee_id, transaction_type, transaction_amount, commission_rate, commission_amount, created_at)
     VALUES (?, 'sale', 1000, 10, 100, '2026-12-05 10:00:00')`,
    [employeeId]
  );
  await db.runAsync(
    `INSERT INTO employee_commissions (employee_id, transaction_type, transaction_amount, commission_rate, commission_amount, created_at)
     VALUES (?, 'overtime', 60, 1.5, 60, '2026-12-06 20:00:00')`,
    [employeeId]
  );
  await db.runAsync(
    "INSERT INTO employee_advances (employee_id, advance_date, amount, status) VALUES (?, '2026-12-07', 200, 'deducted')",
    [employeeId]
  );
  await db.runAsync(
    "INSERT INTO employee_deductions (employee_id, deduction_date, deduction_type, days_deducted, amount, reason) VALUES (?, '2026-12-08', 'late_arrival', 0.1, 50, 'تأخير')",
    [employeeId]
  );

  const res = await api(`/api/employees/${employeeId}/payroll?month=2026-12`, { token: adminToken });
  assert.equal(res.status, 200);
  const payroll = res.json.payroll;
  assert.equal(payroll.basic_salary, 3000);
  assert.equal(payroll.commissions_total, 160);
  assert.equal(payroll.overtime_amount, 60);
  assert.equal(payroll.advances_total, 200);
  assert.equal(payroll.deductions_total, 50);
  assert.equal(payroll.net_salary, 2910);

  const settled = await api(`/api/employees/${employeeId}/settle-salary`, {
    method: 'POST',
    token: adminToken,
    body: { month: '2026-12', use_server_calculation: true, payment_method: 'cash' }
  });
  assert.equal(settled.status, 201);
  assert.equal(settled.json.settlement.net_salary, 2910, 'the stored salary must equal the computed one');
  assert.equal(settled.json.settlement.calculation_source, 'server');
});

test('approving an unpaid leave creates its deduction', async () => {
  const emp = await db.runAsync(
    "INSERT INTO employees (code, name, national_id, job_title, salary_type, basic_salary, allowed_leave_days, status) VALUES ('EMP-LEAVE-1','موظف إجازة','29001011234002','فني','salary',3000,21,'active')"
  );
  const leave = await db.runAsync(
    "INSERT INTO employee_leaves (employee_id, start_date, end_date, days_count, leave_type, reason, status) VALUES (?, '2026-12-20', '2026-12-21', 2, 'unpaid', 'سفر', 'pending')",
    [emp.lastID]
  );

  const approved = await api(`/api/employees/leaves/${leave.lastID}/respond`, {
    method: 'PUT',
    token: adminToken,
    body: { status: 'approved' }
  });
  assert.equal(approved.status, 200);

  const deduction = await db.getAsync(
    "SELECT amount, days_deducted FROM employee_deductions WHERE employee_id = ? AND deduction_type = 'unpaid_leave'",
    [emp.lastID]
  );
  assert.ok(deduction, 'the unpaid leave must reach the deductions table');
  assert.equal(Number(deduction.days_deducted), 2);
  assert.equal(Number(deduction.amount), 200, '3000/30 per day x 2 days');
});

test('annual leave beyond the balance is refused unless forced', async () => {
  const emp = await db.runAsync(
    "INSERT INTO employees (code, name, national_id, job_title, salary_type, basic_salary, allowed_leave_days, status) VALUES ('EMP-LEAVE-2','موظف رصيد','29001011234003','فني','salary',3000,5,'active')"
  );
  const leave = await db.runAsync(
    "INSERT INTO employee_leaves (employee_id, start_date, end_date, days_count, leave_type, reason, status) VALUES (?, '2026-12-22', '2026-12-28', 6, 'annual', 'إجازة', 'pending')",
    [emp.lastID]
  );

  const refused = await api(`/api/employees/leaves/${leave.lastID}/respond`, {
    method: 'PUT',
    token: adminToken,
    body: { status: 'approved' }
  });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.insufficient_leave_balance, true);
  assert.equal(refused.json.remaining_days, 5);

  const forced = await api(`/api/employees/leaves/${leave.lastID}/respond`, {
    method: 'PUT',
    token: adminToken,
    body: { status: 'approved', force: true }
  });
  assert.equal(forced.status, 200);
});

test('official holidays are imported once and never duplicated', async () => {
  const first = await api('/api/attendance/holidays/import', {
    method: 'POST',
    token: adminToken,
    body: { year: 2026 }
  });
  assert.equal(first.status, 200);
  assert.equal(first.json.inserted, 20);

  const second = await api('/api/attendance/holidays/import', {
    method: 'POST',
    token: adminToken,
    body: { year: 2026 }
  });
  assert.equal(second.json.inserted, 0, 'a second import must not duplicate');
  assert.ok(second.json.holidays.length >= 20);
});

test('a work order with missing vehicle stock orders the transfer from its statement', async () => {
  const product = await db.runAsync(
    "INSERT INTO products (name, code, unit_price, stock_quantity, has_serial, item_type) VALUES ('صنف بيان', 'STMT-1', 100, 10, 0, 'product')"
  );
  const vehicle = await db.runAsync(
    "INSERT INTO side_warehouses (name, plate_number) VALUES ('عربية بيان', 'ABC-123')"
  );

  const payload = { items: [{ product_id: product.lastID, quantity: 3, unit_price: 100 }] };
  const trip = await db.runAsync(
    `INSERT INTO trips (rep_id, status, order_type, category, stock_source, vehicle_id, pending_invoice_payload)
     VALUES (1, 'preparing', 'products', 'maintenance', 'vehicle', ?, ?)`,
    [vehicle.lastID, JSON.stringify(payload)]
  );

  const statement = await api(`/api/trips/${trip.lastID}/stock-statement`, { token: adminToken });
  assert.equal(statement.status, 200);
  assert.equal(statement.json.ready_for_field, false);
  assert.equal(statement.json.lines.length, 1);
  assert.equal(statement.json.lines[0].shortage_qty, 3);
  assert.equal(statement.json.lines[0].vehicle_qty, 0);

  const created = await api(`/api/trips/${trip.lastID}/stock-requests/from-statement`, {
    method: 'POST',
    token: adminToken,
    body: {}
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.created, 1);

  const saved = await db.getAsync(
    "SELECT * FROM stock_requests WHERE trip_id = ? AND product_id = ? AND status = 'pending'",
    [trip.lastID, product.lastID]
  );
  assert.ok(saved, 'the transfer request must be stored');
  assert.equal(Number(saved.quantity), 3);
  assert.equal(saved.from_warehouse, 'main');
  assert.equal(saved.to_warehouse, 'side');

  const again = await api(`/api/trips/${trip.lastID}/stock-requests/from-statement`, {
    method: 'POST',
    token: adminToken,
    body: {}
  });
  assert.equal(again.json.created, 0, 'an existing pending request must not be duplicated');
  assert.equal(again.json.skipped, 1);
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

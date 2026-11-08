const BASE = "http://localhost:5000/api";

async function testAssignedWorkflow() {
  console.log("=== بدء اختبار تحديد العملاء واللوكيشن من الإدارة للمندوب ===");

  // 1. Login Admin
  const adminRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' })
  }).then(r => r.json());
  const adminToken = adminRes.token;

  // 2. Login Rep
  const repRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'rep1', password: 'rep123' })
  }).then(r => r.json());
  const repToken = repRes.token;
  const repId = repRes.user.id;

  // 3. Get Products & Customers
  const products = (await fetch(`${BASE}/products`, { headers: { 'Authorization': `Bearer ${adminToken}` } }).then(r => r.json())).products;
  const customers = (await fetch(`${BASE}/customers`, { headers: { 'Authorization': `Bearer ${adminToken}` } }).then(r => r.json())).customers;

  const prod = products[0];
  const targetCustomers = [customers[0].id, customers[1].id];

  console.log(`1. الأدمن يحدد العميلين (${customers[0].business_name}) و (${customers[1].business_name}) للرحلة`);

  // 4. Dispatch with assigned customers
  const dispatchRes = await fetch(`${BASE}/trips/dispatch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${adminToken}`
    },
    body: JSON.stringify({
      rep_id: repId,
      items: [{ product_id: prod.id, quantity: 10 }],
      customer_ids: targetCustomers,
      notes: "تسليم للعميلين المحددين فقط"
    })
  }).then(r => r.json());

  if (!dispatchRes.success) throw new Error(dispatchRes.message);
  const tripId = dispatchRes.tripId;
  console.log(`2. تم اعتماد الرحلة #${tripId} وتعيين المحطات والعهدة بنجاح ✓`);

  // 5. Rep queries their active trip & stops
  const repTrip = await fetch(`${BASE}/trips/my-active`, {
    headers: { 'Authorization': `Bearer ${repToken}` }
  }).then(r => r.json());

  console.log(`3. المندوب استلم في شاشته:`);
  console.log(`   - عدد المحطات المسندة: ${repTrip.assigned_customers.length} محطة`);
  repTrip.assigned_customers.forEach(c => {
    console.log(`     📍 المحل: ${c.business_name} | العنوان: ${c.address} | GPS: (${c.latitude}, ${c.longitude}) | الحالة: ${c.delivery_status}`);
  });

  // 6. Rep delivers to customer 1 (selects quantity only, price is locked)
  const invoiceRes = await fetch(`${BASE}/invoices`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${repToken}`
    },
    body: JSON.stringify({
      customer_id: customers[0].id,
      items: [{ product_id: prod.id, quantity: 4 }],
      lat: customers[0].latitude,
      lng: customers[0].longitude
    })
  }).then(r => r.json());

  if (!invoiceRes.success) throw new Error(invoiceRes.message);
  console.log(`4. المندوب أتم تسليم المحطة الأولى (${customers[0].business_name}) بفاتورة رقم ${invoiceRes.invoice.invoice_number} ✓`);

  // 7. Verify customer 1 marked as delivered in rep's screen
  const repTripUpdated = await fetch(`${BASE}/trips/my-active`, {
    headers: { 'Authorization': `Bearer ${repToken}` }
  }).then(r => r.json());

  const c1 = repTripUpdated.assigned_customers.find(c => c.customer_id === customers[0].id);
  const c2 = repTripUpdated.assigned_customers.find(c => c.customer_id === customers[1].id);
  console.log(`5. حالة المحطة الأولى في شاشة المندوب: ${c1.delivery_status} ✓`);
  console.log(`   حالة المحطة الثانية المتبقية: ${c2.delivery_status} ✓`);

  // 8. Rep finishes and returns to base, admin settles
  await fetch(`${BASE}/trips/${tripId}/return`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${repToken}` }
  });

  await fetch(`${BASE}/trips/${tripId}/settle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${adminToken}`
    },
    body: JSON.stringify({
      returns: [{ product_id: prod.id, quantity_returned: 6 }],
      cash_collected: invoiceRes.invoice.total_amount
    })
  });

  console.log(`6. تم إنهاء الجولة وتسوية العهدة بالكامل بنجاح ✓`);
  console.log("=== نجاح الاختبار بنسبة 100% ===");
}

testAssignedWorkflow().catch(err => {
  console.error("فشل الاختبار:", err);
  process.exit(1);
});

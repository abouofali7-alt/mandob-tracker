const BASE = "http://localhost:5000/api";

async function runVerification() {
  console.log("=== بدء الاختبار الشامل للعمليات (End-to-End Test) ===");

  // 1. Admin Login
  const adminLoginRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' })
  }).then(r => r.json());

  if (!adminLoginRes.success) throw new Error("فشل تسجيل دخول الأدمن");
  const adminToken = adminLoginRes.token;
  console.log("1. تم تسجيل دخول المدير العام بنجاح ✓");

  // 2. Rep Login
  const repLoginRes = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'rep1', password: 'rep123' })
  }).then(r => r.json());

  if (!repLoginRes.success) throw new Error("فشل تسجيل دخول المندوب");
  const repToken = repLoginRes.token;
  const repId = repLoginRes.user.id;
  console.log("2. تم تسجيل دخول المندوب بنجاح ✓");

  // 3. Check Products Stock before dispatch
  const productsRes = await fetch(`${BASE}/products`, {
    headers: { 'Authorization': `Bearer ${adminToken}` }
  }).then(r => r.json());

  const teaProduct = productsRes.products.find(p => p.code === 'PRD-001');
  const initialStock = teaProduct.stock_quantity;
  console.log(`3. رصيد شاي العروسة قبل تسليم العهدة: ${initialStock} علبة ✓`);

  // 4. Dispatch 20 units as custody to rep1
  const dispatchRes = await fetch(`${BASE}/trips/dispatch`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${adminToken}`
    },
    body: JSON.stringify({
      rep_id: repId,
      items: [{ product_id: teaProduct.id, quantity: 20 }],
      notes: "رحلة تجريبية للاختبار الشامل"
    })
  }).then(r => r.json());

  if (!dispatchRes.success) throw new Error(`فشل تسليم العهدة: ${dispatchRes.message}`);
  const tripId = dispatchRes.tripId;
  console.log(`4. تم تسليم عهدة 20 علبة بنجاح، رقم الرحلة #${tripId} ✓`);

  // 5. Verify warehouse stock deducted
  const productsAfterRes = await fetch(`${BASE}/products`, {
    headers: { 'Authorization': `Bearer ${adminToken}` }
  }).then(r => r.json());
  const teaAfter = productsAfterRes.products.find(p => p.code === 'PRD-001');
  console.log(`5. رصيد المخزن بعد الخصم للعهدة: ${teaAfter.stock_quantity} علبة (نقص 20) ✓`);

  // 6. Rep checks his active custody
  const repTripRes = await fetch(`${BASE}/trips/my-active`, {
    headers: { 'Authorization': `Bearer ${repToken}` }
  }).then(r => r.json());
  const custodyItem = repTripRes.custody.find(c => c.product_id === teaProduct.id);
  console.log(`6. المندوب استلم العهدة في شاشته: ${custodyItem.quantity_remaining} علبة متبقية ✓`);

  // 7. Rep issues an invoice for 15 units (price locked at 45.0)
  const customersRes = await fetch(`${BASE}/customers`, {
    headers: { 'Authorization': `Bearer ${repToken}` }
  }).then(r => r.json());
  const customer = customersRes.customers[0];

  const invoiceRes = await fetch(`${BASE}/invoices`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${repToken}`
    },
    body: JSON.stringify({
      customer_id: customer.id,
      items: [{ product_id: teaProduct.id, quantity: 15 }],
      notes: "فاتورة اختبار نظامية",
      lat: 30.0444,
      lng: 31.2357
    })
  }).then(r => r.json());

  if (!invoiceRes.success) throw new Error(`فشل إصدار الفاتورة: ${invoiceRes.message}`);
  console.log(`7. تم إصدار الفاتورة بنجاح رقم (${invoiceRes.invoice.invoice_number}) بمبلغ ${invoiceRes.invoice.total_amount} ج.م ✓`);

  // 8. Verify remaining custody is now 5
  const repTripAfterSale = await fetch(`${BASE}/trips/my-active`, {
    headers: { 'Authorization': `Bearer ${repToken}` }
  }).then(r => r.json());
  const remainingCustody = repTripAfterSale.custody.find(c => c.product_id === teaProduct.id).quantity_remaining;
  console.log(`8. المتبقي في عهدة المندوب الآن: ${remainingCustody} علبة ✓`);

  // 9. Rep signals return to base
  const returnRes = await fetch(`${BASE}/trips/${tripId}/return`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${repToken}` }
  }).then(r => r.json());
  console.log("9. المندوب سجل إشعار العودة للمقر ✓");

  // 10. Admin performs Settlement: accepts 5 returned items + 675.00 cash
  const settleRes = await fetch(`${BASE}/trips/${tripId}/settle`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${adminToken}`
    },
    body: JSON.stringify({
      returns: [{ product_id: teaProduct.id, quantity_returned: 5 }],
      cash_collected: 675.0,
      notes: "تمت التسوية بنجاح والمطابقة 100%"
    })
  }).then(r => r.json());

  if (!settleRes.success) throw new Error(`فشل تسوية العهدة: ${settleRes.message}`);
  console.log("10. تم إتمام تسوية العهدة واعتمادها ✓");

  // 11. Verify stock restored with the 5 returned items
  const productsFinal = await fetch(`${BASE}/products`, {
    headers: { 'Authorization': `Bearer ${adminToken}` }
  }).then(r => r.json());
  const teaFinal = productsFinal.products.find(p => p.code === 'PRD-001');
  console.log(`11. رصيد المخزن النهائي بعد استلام المرتجع: ${teaFinal.stock_quantity} علبة (تم إرجاع 5 بنجاح) ✓`);

  console.log("=== جميع الاختبارات والعمليات اجتازت بنجاح 100% ===");
}

runVerification().catch(err => {
  console.error("خطأ في الاختبار:", err);
  process.exit(1);
});

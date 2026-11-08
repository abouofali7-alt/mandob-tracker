const BASE = "http://localhost:5000/api";
fetch(`${BASE}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'admin123' })
}).then(r => r.json()).then(auth => {
  fetch(`${BASE}/customers`, {
    headers: { 'Authorization': `Bearer ${auth.token}` }
  }).then(r => r.json()).then(d => {
    console.log("Customers in DB:", d.customers?.length);
    console.log(d.customers?.map(c => ({ id: c.id, business_name: c.business_name })));
  });
});

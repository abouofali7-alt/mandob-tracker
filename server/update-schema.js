const { db, initDB } = require('./src/config/db');

async function updateSchema() {
  await initDB();
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS trip_customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      status TEXT DEFAULT 'pending',
      invoice_id INTEGER,
      notes TEXT,
      FOREIGN KEY (trip_id) REFERENCES trips(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );
  `);
  console.log("✅ تم إضافة جدول trip_customers لربط الأوردرات والعملاء المحددين للرحلة");
}

updateSchema().then(() => process.exit(0)).catch(err => { console.error(err); process.exit(1); });

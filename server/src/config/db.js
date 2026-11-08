const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, '..', '..', 'data.db');
const db = new sqlite3.Database(dbPath);

// Helper for promise-based queries
db.runAsync = function (sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
};

db.getAsync = function (sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
};

db.allAsync = function (sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
};

async function initDB() {
  await db.runAsync("PRAGMA journal_mode = WAL;");
  await db.runAsync("PRAGMA foreign_keys = ON;");

  // Users table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'rep',
      phone TEXT,
      status TEXT DEFAULT 'active',
      is_on_trip INTEGER DEFAULT 0,
      current_lat REAL,
      current_lng REAL,
      last_active DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Products table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT,
      unit TEXT DEFAULT 'قطعة',
      unit_price REAL NOT NULL,
      stock_quantity INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Customers table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      business_name TEXT,
      phone TEXT,
      address TEXT,
      latitude REAL,
      longitude REAL,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Trips table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS trips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rep_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress',
      start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
      end_time DATETIME,
      total_sales_amount REAL DEFAULT 0,
      cash_collected REAL DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );
  `);

  // Trip Items (Custody)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS trip_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity_given INTEGER NOT NULL,
      quantity_sold INTEGER NOT NULL DEFAULT 0,
      quantity_returned INTEGER NOT NULL DEFAULT 0,
      difference INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (trip_id) REFERENCES trips(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  // Trip Customers (Assigned stops / orders for this trip)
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

  // Invoices
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      trip_id INTEGER NOT NULL,
      rep_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      total_amount REAL NOT NULL,
      payment_status TEXT DEFAULT 'paid',
      lat_at_sale REAL,
      lng_at_sale REAL,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (trip_id) REFERENCES trips(id),
      FOREIGN KEY (rep_id) REFERENCES users(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );
  `);

  // Invoice Items
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total_price REAL NOT NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  // Location Logs
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS location_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER,
      rep_id INTEGER NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      speed REAL DEFAULT 0,
      battery INTEGER,
      recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (rep_id) REFERENCES users(id),
      FOREIGN KEY (trip_id) REFERENCES trips(id)
    );
  `);

  // System Settings table (for Google Maps API Key and app configs)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Seed default Admin & Rep if users empty
  const userCount = await db.getAsync("SELECT COUNT(*) as count FROM users");
  if (userCount.count === 0) {
    const adminPass = await bcrypt.hash('admin123', 10);
    const repPass = await bcrypt.hash('rep123', 10);

    await db.runAsync(
      `INSERT INTO users (name, username, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)`,
      ['المدير العام', 'admin', adminPass, 'admin', '01000000001']
    );

    await db.runAsync(
      `INSERT INTO users (name, username, password_hash, role, phone, current_lat, current_lng) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['أحمد المندوب', 'rep1', repPass, 'rep', '01123456789', 30.0444, 31.2357]
    );

    console.log('✅ تم إنشاء حساب الأدمن (admin / admin123) والمندوب (rep1 / rep123)');
  }
}

module.exports = { db, initDB };

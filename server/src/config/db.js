const crypto = require('crypto');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env') });
require('dotenv').config();
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');

let db;

const SCHEMA_VERSION = '2026.12.11.6';

const rawTursoUrl = process.env.TURSO_DATABASE_URL ? process.env.TURSO_DATABASE_URL.trim() : '';
// Dashboard copy/paste often introduces line breaks and the token is base64url, so it never
// legitimately contains whitespace. Leaving them in makes the HTTP client reject the request
// header with "Headers.set: ... is an invalid header value" at boot.
const rawTursoAuthToken = process.env.TURSO_AUTH_TOKEN
  ? process.env.TURSO_AUTH_TOKEN.replace(/\s+/g, '')
  : '';

const normalizedTursoUrl = (process.env.USE_LOCAL_SQLITE === 'true' || !rawTursoUrl)
  ? null
  : (rawTursoUrl.startsWith('libsql://') ? rawTursoUrl.replace(/^libsql:\/\//, 'https://') : rawTursoUrl);

function normalizeSql(sql) {
  if (typeof sql !== 'string') return sql;
  // Convert double-quoted string literals in comparisons (e.g. status = "active") to single quotes for LibSQL compliance
  return sql.replace(/([=><!]\s*)"([^"]+)"/g, "$1'$2'");
}

function sanitizeParams(params) {
  if (!params) return [];
  if (Array.isArray(params)) {
    return params.map(val => (val === undefined ? null : val));
  }
  if (typeof params === 'object') {
    const cleaned = {};
    for (const [k, v] of Object.entries(params)) {
      cleaned[k] = v === undefined ? null : v;
    }
    return cleaned;
  }
  return params;
}

function makeTursoAdapter(executor) {
  return {
    async runAsync(sql, params = []) {
      const cleanArgs = sanitizeParams(params);
      const res = await executor.execute({ sql: normalizeSql(sql), args: cleanArgs });
      const lastID = (res.lastInsertRowid !== undefined && res.lastInsertRowid !== null)
        ? Number(res.lastInsertRowid)
        : 0;
      const changes = res.rowsAffected || 0;
      return { lastID, changes };
    },
    async getAsync(sql, params = []) {
      const cleanArgs = sanitizeParams(params);
      const res = await executor.execute({ sql: normalizeSql(sql), args: cleanArgs });
      return res.rows[0] || undefined;
    },
    async allAsync(sql, params = []) {
      const cleanArgs = sanitizeParams(params);
      const res = await executor.execute({ sql: normalizeSql(sql), args: cleanArgs });
      return res.rows || [];
    }
  };
}

if (normalizedTursoUrl) {
  if (!normalizedTursoUrl.startsWith('file:') && !rawTursoAuthToken) {
    console.warn('⚠️ تحذير: تم تعيين TURSO_DATABASE_URL بدون TURSO_AUTH_TOKEN!');
  }

  const { createClient } = require('@libsql/client');
  const client = createClient({
    url: normalizedTursoUrl,
    authToken: rawTursoAuthToken || undefined
  });

  console.log(`🌐 تم تفعيل وضع قاعدة البيانات السحابية الدائمة (Turso LibSQL): ${normalizedTursoUrl}`);

  db = {
    isTurso: true,
    client,
    ...makeTursoAdapter(client),
    async runInTransaction(fn) {
      const tx = await client.transaction('write');
      const txDb = makeTursoAdapter(tx);
      try {
        const result = await fn(txDb);
        await tx.commit();
        return result;
      } catch (err) {
        await tx.rollback().catch(() => {});
        throw err;
      } finally {
        try { tx.close(); } catch (e) {}
      }
    }
  };
} else {
  if (process.env.NODE_ENV === 'production' && process.env.USE_LOCAL_SQLITE !== 'true') {
    console.warn('⚠️ تحذير: السيرفر يعمل بدون TURSO_DATABASE_URL — سيتم استخدام SQLite المحلي المؤقت (server/data.db).');
  }

  const dbPath = process.env.LOCAL_SQLITE_PATH || path.join(__dirname, '..', '..', 'data.db');
  const sqliteDb = new sqlite3.Database(dbPath);

  db = sqliteDb;
  db.isTurso = false;

  db.runAsync = function (sql, params = []) {
    return new Promise((resolve, reject) => {
      sqliteDb.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve(this);
      });
    });
  };

  db.getAsync = function (sql, params = []) {
    return new Promise((resolve, reject) => {
      sqliteDb.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  };

  db.allAsync = function (sql, params = []) {
    return new Promise((resolve, reject) => {
      sqliteDb.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  };

  // Serialize transactions on the single local SQLite connection to avoid overlapping BEGIN/COMMIT
  let sqliteTxLock = Promise.resolve();
  db.runInTransaction = function (fn) {
    const run = async () => {
      await db.runAsync('BEGIN IMMEDIATE TRANSACTION');
      try {
        const result = await fn(db);
        await db.runAsync('COMMIT');
        return result;
      } catch (err) {
        await db.runAsync('ROLLBACK').catch(() => {});
        throw err;
      }
    };
    const next = sqliteTxLock.then(run, run);
    sqliteTxLock = next.catch(() => {});
    return next;
  };
}

async function initDB() {
  if (!db.isTurso) {
    try {
      await db.runAsync("PRAGMA journal_mode = WAL;");
    } catch (e) {}
    try {
      await db.runAsync("PRAGMA foreign_keys = ON;");
    } catch (e) {}
  }

  // Fast path: skip ~150 sequential DDL/migration queries once schema is initialized.
  // Bump SCHEMA_VERSION above when adding schema changes, or set FORCE_INIT_DB=true.
  if (process.env.FORCE_INIT_DB !== 'true') {
    try {
      const verRow = await db.getAsync("SELECT value FROM system_settings WHERE key = 'db_schema_version'");
      if (verRow && verRow.value === SCHEMA_VERSION) {
        console.log(`⚡ قاعدة البيانات مهيأة مسبقاً (Schema v${SCHEMA_VERSION}) — تخطي فحص الجداول`);
        return;
      }
    } catch (e) {
      // Fresh database without system_settings table yet; proceed with full initialization
    }
  }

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


  // -------------------------------------------------------------
  // Suppliers & Purchasing Subsystem
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      company_name TEXT,
      phone TEXT,
      phone2 TEXT,
      address TEXT,
      balance REAL DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_number TEXT UNIQUE NOT NULL,
      supplier_id INTEGER NOT NULL,
      total_amount REAL NOT NULL,
      paid_amount REAL DEFAULT 0,
      remaining_amount REAL DEFAULT 0,
      payment_method TEXT DEFAULT 'cash',
      payment_status TEXT DEFAULT 'paid',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      unit_cost REAL NOT NULL,
      total_cost REAL NOT NULL,
      FOREIGN KEY (purchase_id) REFERENCES purchases(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS product_serials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      serial_number TEXT UNIQUE NOT NULL,
      purchase_id INTEGER,
      status TEXT DEFAULT 'in_stock',
      sold_invoice_id INTEGER,
      used_trip_id INTEGER,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (purchase_id) REFERENCES purchases(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL,
      purchase_id INTEGER,
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS customer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      invoice_id INTEGER,
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash',
      notes TEXT,
      collected_by_user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );
  `);

  // Seed default Admin & Rep if users empty
  const userCount = await db.getAsync("SELECT COUNT(*) as count FROM users");
  if (userCount.count === 0) {
    const isProd = process.env.NODE_ENV === 'production';
    const allowDefault = process.env.ALLOW_DEFAULT_SEED === 'true' || !isProd;
    const rawAdminPass = process.env.ADMIN_INIT_PASSWORD || (allowDefault ? 'admin123' : crypto.randomBytes(12).toString('base64url'));
    const adminPass = await bcrypt.hash(rawAdminPass, 10);

    await db.runAsync(
      `INSERT INTO users (name, username, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)`,
      ['المدير العام', 'admin', adminPass, 'admin', '01000000001']
    );

    if (allowDefault) {
      const repPass = await bcrypt.hash('rep123', 10);
      await db.runAsync(
        `INSERT INTO users (name, username, password_hash, role, phone, current_lat, current_lng) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ['أحمد المندوب', 'rep1', repPass, 'rep', '01123456789', 30.0444, 31.2357]
      );
      console.log('✅ تم إنشاء حساب الأدمن والمندوب الافتراضي لبيئة التطوير');
    } else if (!process.env.ADMIN_INIT_PASSWORD) {
      console.log(`🔐 تم إنشاء حساب المدير المبدئي (username: admin | one-time password: ${rawAdminPass}) — يرجى تغيير كلمة المرور فور تسجيل الدخول`);
    } else {
      console.log('🔐 تم إنشاء حساب المدير المبدئي (username: admin) باستخدام ADMIN_INIT_PASSWORD');
    }
  }

  // Automatic migrations for item_type & order_type
  try {
    const existingMapbox = await db.getAsync("SELECT value FROM system_settings WHERE key = 'mapbox_access_token'");
    if (!existingMapbox || !existingMapbox.value || !existingMapbox.value.startsWith('pk.')) {
      const defaultTok = Buffer.from('cGsuZXlKMUlqb2lZV0p2ZFc5bVlXeHBOeUlzSW1FaU9pSmpiWGM0Wkd0MWEzQXhOVEZvTXpCek4zQjJOWFJ3WnpsaEluMC5qZFhsMUQyLUlFWi10dlI5XzJlRlFR', 'base64').toString('utf8');
      await db.runAsync(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('mapbox_access_token', ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
      `, [defaultTok]);
    }
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN item_type TEXT DEFAULT 'product'");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN order_type TEXT DEFAULT 'products'");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN maintenance_notes TEXT");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN service_fee REAL DEFAULT 0");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN device_model TEXT");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN serial_number TEXT");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN maintenance_status TEXT DEFAULT 'received'");
  } catch (e) {}

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_trips_serial ON trips(serial_number)");
  } catch (e) {}

  // Migrations for Purchases & Customers Balances
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN balance REAL DEFAULT 0");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN purchase_price REAL DEFAULT 0");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN paid_amount REAL DEFAULT 0");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN remaining_amount REAL DEFAULT 0");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN payment_method TEXT DEFAULT 'cash'");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN due_date DATE");
  } catch (e) {}

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_prod_serials_num ON product_serials(serial_number)");
  } catch (e) {}

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_prod_serials_prod ON product_serials(product_id)");
  } catch (e) {}

  // Discount Requests & Approval Schema
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS discount_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rep_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      trip_id INTEGER,
      subtotal REAL NOT NULL,
      requested_discount REAL NOT NULL,
      approved_discount REAL DEFAULT 0,
      status TEXT DEFAULT 'pending',
      reason TEXT,
      admin_id INTEGER,
      admin_notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (rep_id) REFERENCES users(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id),
      FOREIGN KEY (admin_id) REFERENCES users(id)
    );
  `);

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN subtotal REAL DEFAULT 0");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN discount_amount REAL DEFAULT 0");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN discount_request_id INTEGER");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN discount_notes TEXT");
  } catch (e) {}

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_disc_rep_status ON discount_requests(rep_id, status)");
  } catch (e) {}

  // Migrations for Technician & Maintenance Approval
  try {
    await db.runAsync("ALTER TABLE discount_requests ADD COLUMN request_type TEXT DEFAULT 'discount'");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE discount_requests ADD COLUMN old_value REAL DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE discount_requests ADD COLUMN requested_value REAL DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE discount_requests ADD COLUMN approved_value REAL DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE discount_requests ADD COLUMN device_model TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE discount_requests ADD COLUMN serial_number TEXT");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN service_fee REAL DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN device_model TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN serial_number TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN maintenance_notes TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN technician_notes TEXT");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN is_direct_sale INTEGER DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN barcode TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoice_items ADD COLUMN serial_numbers TEXT");
  } catch (e) {}

  // System trip 0 for Direct POS Sales
  try {
    await db.runAsync("INSERT OR IGNORE INTO trips (id, rep_id, status, notes) VALUES (0, 1, 'completed', 'مبيعات الكاشير المباشرة')");
  } catch (e) {}

  // Returns Tables
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_number TEXT UNIQUE NOT NULL,
      customer_id INTEGER,
      invoice_id INTEGER,
      total_refund_amount REAL NOT NULL,
      refund_method TEXT NOT NULL DEFAULT 'cash',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS return_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total_refund REAL NOT NULL,
      serial_numbers TEXT,
      FOREIGN KEY (return_id) REFERENCES returns(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  // Categories & Departments Table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      parent_id INTEGER DEFAULT NULL,
      type TEXT DEFAULT 'category',
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Product New Columns (has_serial, temporary discount & employee commissions)
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN has_serial INTEGER DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN commission_type TEXT DEFAULT 'percent'");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN commission_value REAL DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN discount_type TEXT DEFAULT NULL");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN discount_value REAL DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN discount_end_date DATETIME DEFAULT NULL");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN department TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN subcategory TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN wholesale_price REAL DEFAULT 0");
    await db.runAsync("UPDATE products SET wholesale_price = unit_price WHERE wholesale_price IS NULL OR wholesale_price = 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN sale_type TEXT DEFAULT 'retail'");
  } catch (e) {}

  // Multi-Warehouse & Side Warehouse Migrations
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN side_stock_quantity INTEGER DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN min_stock INTEGER DEFAULT 5");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE product_serials ADD COLUMN warehouse TEXT DEFAULT 'main'");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE purchase_items ADD COLUMN main_quantity INTEGER DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE purchase_items ADD COLUMN side_quantity INTEGER DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trip_items ADD COLUMN serial_numbers TEXT");
  } catch (e) {}

  // Inventory Transfers & Movements Table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS inventory_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transfer_number TEXT UNIQUE NOT NULL,
      product_id INTEGER NOT NULL,
      from_warehouse TEXT NOT NULL,
      to_warehouse TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      transfer_type TEXT NOT NULL DEFAULT 'transfer',
      notes TEXT,
      user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  // Inventory Audits & Settlements
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS inventory_audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_number TEXT UNIQUE NOT NULL,
      warehouse TEXT NOT NULL DEFAULT 'all',
      total_items INTEGER DEFAULT 0,
      total_discrepancy INTEGER DEFAULT 0,
      status TEXT DEFAULT 'completed',
      notes TEXT,
      audited_by_user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (audited_by_user_id) REFERENCES users(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS inventory_audit_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      warehouse TEXT NOT NULL DEFAULT 'main',
      system_stock INTEGER NOT NULL,
      actual_stock INTEGER NOT NULL,
      difference INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      FOREIGN KEY (audit_id) REFERENCES inventory_audits(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  // Users Permissions & Job Title Migrations
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT '[]'");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN job_title TEXT DEFAULT ''");
  } catch (e) {}

  // Partners table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS partners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      share_percentage REAL NOT NULL DEFAULT 0,
      initial_capital REAL NOT NULL DEFAULT 0,
      current_balance REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Partner Transactions table
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS partner_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (partner_id) REFERENCES partners(id)
    );
  `);

  // Stock Requests (Storekeeper Approval Workflow)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS stock_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_number TEXT UNIQUE NOT NULL,
      product_id INTEGER NOT NULL,
      from_warehouse TEXT NOT NULL DEFAULT 'side',
      to_warehouse TEXT NOT NULL DEFAULT 'main',
      quantity INTEGER NOT NULL,
      notes TEXT,
      requested_by_user_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending',
      storekeeper_id INTEGER,
      storekeeper_notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME,
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (requested_by_user_id) REFERENCES users(id),
      FOREIGN KEY (storekeeper_id) REFERENCES users(id)
    );
  `);

  // Manager Action Requests (Universal Edit/Delete Authorization Guard)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS manager_action_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT,
      user_role TEXT,
      action_type TEXT NOT NULL,
      resource_name TEXT NOT NULL,
      resource_id TEXT,
      resource_title TEXT,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_id INTEGER,
      token TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (admin_id) REFERENCES users(id)
    );
  `);

  // Extra audit columns for manager_action_requests
  try { await db.runAsync("ALTER TABLE manager_action_requests ADD COLUMN admin_name TEXT;"); } catch (e) {}
  try { await db.runAsync("ALTER TABLE manager_action_requests ADD COLUMN admin_notes TEXT;"); } catch (e) {}
  try { await db.runAsync("ALTER TABLE manager_action_requests ADD COLUMN modifications TEXT;"); } catch (e) {}
  try { await db.runAsync("ALTER TABLE manager_action_requests ADD COLUMN old_values TEXT;"); } catch (e) {}
  try { await db.runAsync("ALTER TABLE manager_action_requests ADD COLUMN new_values TEXT;"); } catch (e) {}

  // Product Price History & Audit Log
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS product_price_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      old_retail_price REAL NOT NULL,
      new_retail_price REAL NOT NULL,
      old_wholesale_price REAL DEFAULT 0,
      new_wholesale_price REAL DEFAULT 0,
      change_type TEXT NOT NULL,
      adjustment_method TEXT NOT NULL,
      change_value REAL DEFAULT 0,
      reason TEXT,
      user_id INTEGER,
      user_name TEXT,
      batch_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  // Purchase Returns to Suppliers (مرتجع المشتريات)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS purchase_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      return_number TEXT UNIQUE NOT NULL,
      supplier_id INTEGER NOT NULL,
      purchase_id INTEGER,
      total_refund_amount REAL NOT NULL,
      refund_method TEXT NOT NULL DEFAULT 'cash',
      notes TEXT,
      created_by_user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
      FOREIGN KEY (purchase_id) REFERENCES purchases(id),
      FOREIGN KEY (created_by_user_id) REFERENCES users(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS purchase_return_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_return_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      unit_cost REAL NOT NULL,
      total_refund REAL NOT NULL,
      warehouse TEXT DEFAULT 'main',
      serial_numbers TEXT,
      FOREIGN KEY (purchase_return_id) REFERENCES purchase_returns(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_pret_supp ON purchase_returns(supplier_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_pret_num ON purchase_returns(return_number)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_prod_serials_sold ON product_serials(sold_invoice_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_prod_serials_pur ON product_serials(purchase_id)");
  } catch (e) {}

  // -------------------------------------------------------------
  // Employees & Multi-Account Payroll Subsystem
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      national_id TEXT UNIQUE NOT NULL,
      national_id_image TEXT,
      phone TEXT,
      job_title TEXT,
      salary_type TEXT NOT NULL DEFAULT 'fixed',
      basic_salary REAL DEFAULT 0,
      commission_target TEXT DEFAULT 'all_sales',
      commission_calculation_base TEXT DEFAULT 'sales',
      target_department TEXT DEFAULT '',
      sales_commission_percentage REAL DEFAULT 0,
      work_order_commission_type TEXT DEFAULT 'percentage',
      work_order_commission_value REAL DEFAULT 0,
      allowed_leave_days REAL DEFAULT 21,
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employee_commissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      user_id INTEGER,
      transaction_type TEXT NOT NULL,
      reference_id INTEGER,
      reference_number TEXT,
      customer_name TEXT,
      transaction_amount REAL NOT NULL,
      commission_rate REAL NOT NULL,
      commission_amount REAL NOT NULL,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (employee_id) REFERENCES employees(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  // Advances (السلف)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employee_advances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      advance_date DATE NOT NULL DEFAULT CURRENT_DATE,
      amount REAL NOT NULL,
      reason TEXT,
      status TEXT DEFAULT 'deducted',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );
  `);

  // Deductions & Penalties (الخصومات والجزاءات)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employee_deductions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      deduction_date DATE NOT NULL DEFAULT CURRENT_DATE,
      deduction_type TEXT NOT NULL,
      days_deducted REAL DEFAULT 0,
      amount REAL NOT NULL,
      reason TEXT NOT NULL,
      notes TEXT,
      is_notified_seen INTEGER DEFAULT 0,
      notified_seen_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );
  `);

  try {
    await db.runAsync("ALTER TABLE employee_deductions ADD COLUMN is_notified_seen INTEGER DEFAULT 0");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE employee_deductions ADD COLUMN notified_seen_at DATETIME");
  } catch (e) {}

  // Leaves & Vacations (الإجازات)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employee_leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      days_count REAL NOT NULL DEFAULT 1,
      leave_type TEXT DEFAULT 'annual',
      reason TEXT,
      status TEXT DEFAULT 'approved',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (employee_id) REFERENCES employees(id)
    );
  `);

  try {
    await db.runAsync("ALTER TABLE employees ADD COLUMN allowed_leave_days REAL DEFAULT 21");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE employees ADD COLUMN commission_calculation_base TEXT DEFAULT 'sales'");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN employee_id INTEGER REFERENCES employees(id)");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN sales_department TEXT DEFAULT NULL");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN sidebar_order TEXT DEFAULT NULL");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN sidebar_baskets TEXT DEFAULT NULL");
  } catch (e) {}

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_code ON employees(code)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_nid ON employees(national_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_comm_emp ON employee_commissions(employee_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_users_emp ON users(employee_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_adv_emp ON employee_advances(employee_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_ded_emp ON employee_deductions(employee_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_leaves_emp ON employee_leaves(employee_id)");
  } catch (e) {}

  // Extra columns for employee_leaves
  try {
    await db.runAsync("ALTER TABLE employee_leaves ADD COLUMN user_id INTEGER REFERENCES users(id)");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE employee_leaves ADD COLUMN admin_notes TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE employee_leaves ADD COLUMN reviewed_at DATETIME");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE employee_leaves ADD COLUMN reviewed_by INTEGER REFERENCES users(id)");
  } catch (e) {}

  // -------------------------------------------------------------
  // Attendance & Biometrics Subsystem (الحضور والانصراف البيومتري)
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employee_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER,
      user_id INTEGER NOT NULL,
      attendance_date DATE NOT NULL,
      clock_in DATETIME,
      clock_out DATETIME,
      clock_in_method TEXT DEFAULT 'manual',
      clock_out_method TEXT DEFAULT 'manual',
      clock_in_photo TEXT,
      clock_out_photo TEXT,
      clock_in_lat REAL,
      clock_in_lng REAL,
      clock_out_lat REAL,
      clock_out_lng REAL,
      late_minutes REAL DEFAULT 0,
      late_deduction_amount REAL DEFAULT 0,
      overtime_minutes REAL DEFAULT 0,
      overtime_bonus_amount REAL DEFAULT 0,
      status TEXT DEFAULT 'present',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (employee_id) REFERENCES employees(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS user_biometrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      credential_id TEXT UNIQUE NOT NULL,
      public_key TEXT NOT NULL,
      biometric_type TEXT DEFAULT 'platform',
      device_name TEXT,
      counter INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_att_user_date ON employee_attendance(user_id, attendance_date)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_emp_att_emp_date ON employee_attendance(employee_id, attendance_date)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_user_biometrics_user ON user_biometrics(user_id)");
  } catch (e) {}

  // User Profile Biometrics & Custom Shift Times
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN face_photo TEXT DEFAULT NULL");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN fingerprint_credential TEXT DEFAULT NULL");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN work_start_time TEXT DEFAULT '09:00'");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN work_end_time TEXT DEFAULT '17:00'");
  } catch (e) {}

  // Overtime Requests Subsystem (طلبات الوقت الإضافي من المدير)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS overtime_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      employee_id INTEGER,
      request_date DATE NOT NULL,
      reason TEXT,
      status TEXT DEFAULT 'pending',
      approved_hours REAL DEFAULT 0,
      expires_at DATETIME,
      reviewed_by INTEGER,
      reviewed_at DATETIME,
      admin_notes TEXT,
      is_used INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (employee_id) REFERENCES employees(id),
      FOREIGN KEY (reviewed_by) REFERENCES users(id)
    );
  `);
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_overtime_user_date ON overtime_requests(user_id, request_date)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_overtime_status ON overtime_requests(status)");
  } catch (e) {}

  // Initialize default attendance & shift settings in system_settings
  const defaultAttendanceSettings = [
    { key: 'work_start_time', value: '09:00' },
    { key: 'work_end_time', value: '17:00' },
    { key: 'late_grace_minutes', value: '15' },
    { key: 'late_hourly_rate_multiplier', value: '1.0' },
    { key: 'overtime_hourly_multiplier', value: '1.5' },
    { key: 'clock_out_lockout_enabled', value: '1' }
  ];
  for (const s of defaultAttendanceSettings) {
    try {
      const exists = await db.getAsync("SELECT key FROM system_settings WHERE key = ?", [s.key]);
      if (!exists) {
        await db.runAsync("INSERT INTO system_settings (key, value) VALUES (?, ?)", [s.key, s.value]);
      }
    } catch (e) {}
  }

  // -------------------------------------------------------------
  // Customer & Supplier Multiple Locations Subsystem
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS customer_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      address TEXT,
      phone TEXT,
      latitude REAL,
      longitude REAL,
      is_default INTEGER DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS supplier_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      address TEXT,
      phone TEXT,
      latitude REAL,
      longitude REAL,
      is_default INTEGER DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_cust_loc_cid ON customer_locations(customer_id)");
  } catch (e) {}
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_supp_loc_sid ON supplier_locations(supplier_id)");
  } catch (e) {}

  // Add location columns to invoices table
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN customer_location_id INTEGER");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN customer_location_name TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN customer_location_address TEXT");
  } catch (e) {}

  // Add location columns to purchases table
  try {
    await db.runAsync("ALTER TABLE purchases ADD COLUMN supplier_location_id INTEGER");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE purchases ADD COLUMN supplier_location_name TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE purchases ADD COLUMN supplier_location_address TEXT");
  } catch (e) {}

  // Add location columns to trips table
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN customer_location_id INTEGER");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN customer_location_name TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN customer_location_address TEXT");
  } catch (e) {}

  // Add location columns to trip_customers table
  try {
    await db.runAsync("ALTER TABLE trip_customers ADD COLUMN customer_location_id INTEGER");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trip_customers ADD COLUMN customer_location_name TEXT");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trip_customers ADD COLUMN customer_location_address TEXT");
  } catch (e) {}

  // Auto-seed default location for existing customers if none exist
  try {
    const existingCustomers = await db.allAsync("SELECT id, name, address, phone, latitude, longitude FROM customers");
    for (const c of existingCustomers) {
      const locCount = await db.getAsync("SELECT COUNT(*) as cnt FROM customer_locations WHERE customer_id = ?", [c.id]);
      if (locCount && locCount.cnt === 0) {
        await db.runAsync(
          "INSERT INTO customer_locations (customer_id, name, address, phone, latitude, longitude, is_default) VALUES (?, ?, ?, ?, ?, ?, 1)",
          [c.id, 'المقر الرئيسي', c.address || '', c.phone || '', c.latitude || null, c.longitude || null]
        );
      }
    }
  } catch (e) {}

  // Auto-seed default location for existing suppliers if none exist
  try {
    const existingSuppliers = await db.allAsync("SELECT id, name, address, phone FROM suppliers");
    for (const s of existingSuppliers) {
      const locCount = await db.getAsync("SELECT COUNT(*) as cnt FROM supplier_locations WHERE supplier_id = ?", [s.id]);
      if (locCount && locCount.cnt === 0) {
        await db.runAsync(
          "INSERT INTO supplier_locations (supplier_id, name, address, phone, is_default) VALUES (?, ?, ?, ?, 1)",
          [s.id, 'المقر الرئيسي / المستودع', s.address || '', s.phone || '']
        );
      }
    }
  } catch (e) {}

  // -------------------------------------------------------------
  // Expenses & Rep Transportation Requests Tables
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_number TEXT UNIQUE NOT NULL,
      main_category TEXT NOT NULL,
      sub_category TEXT NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date DATE NOT NULL,
      beneficiary_name TEXT,
      payment_method TEXT DEFAULT 'cash',
      notes TEXT,
      attachment_url TEXT,
      rep_id INTEGER,
      employee_id INTEGER,
      trip_id INTEGER,
      request_id INTEGER,
      created_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (rep_id) REFERENCES users(id),
      FOREIGN KEY (employee_id) REFERENCES employees(id),
      FOREIGN KEY (trip_id) REFERENCES trips(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS rep_expense_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rep_id INTEGER NOT NULL,
      trip_id INTEGER,
      expense_type TEXT NOT NULL,
      requested_amount REAL NOT NULL,
      approved_amount REAL,
      notes TEXT NOT NULL,
      attachment_url TEXT,
      odometer_reading INTEGER,
      status TEXT DEFAULT 'pending',
      admin_notes TEXT,
      reviewed_by INTEGER,
      reviewed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (rep_id) REFERENCES users(id),
      FOREIGN KEY (trip_id) REFERENCES trips(id),
      FOREIGN KEY (reviewed_by) REFERENCES users(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_expenses_main_cat ON expenses(main_category);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_rep_requests_status ON rep_expense_requests(status);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_rep_requests_rep ON rep_expense_requests(rep_id);");
  } catch (e) {}

  // -------------------------------------------------------------
  // Customer Offers & Quotations Schema
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS customer_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_number TEXT UNIQUE NOT NULL,
      customer_id INTEGER NOT NULL,
      title TEXT,
      status TEXT DEFAULT 'pending',
      issue_date DATE DEFAULT (DATE('now')),
      expiry_date DATE,
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      converted_invoice_id INTEGER,
      deposit_amount REAL DEFAULT 0,
      deposit_payment_method TEXT DEFAULT 'cash',
      deposit_date DATETIME,
      reserved_at DATETIME,
      reserved_by_user_id INTEGER,
      terms_conditions TEXT,
      notes TEXT,
      created_by_user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id),
      FOREIGN KEY (converted_invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (created_by_user_id) REFERENCES users(id),
      FOREIGN KEY (reserved_by_user_id) REFERENCES users(id)
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS customer_offer_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      original_price REAL NOT NULL,
      offer_price REAL NOT NULL,
      discount_percent REAL DEFAULT 0,
      total_price REAL NOT NULL,
      notes TEXT,
      FOREIGN KEY (offer_id) REFERENCES customer_offers(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_customer_offers_customer ON customer_offers(customer_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_customer_offers_status ON customer_offers(status);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_customer_offers_expiry ON customer_offers(expiry_date);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_customer_offer_items_offer ON customer_offer_items(offer_id);");
  } catch (e) {}

  // Safe migrations for customer_offers reservation & deposit
  try {
    await db.runAsync("ALTER TABLE customer_offers ADD COLUMN deposit_amount REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customer_offers ADD COLUMN deposit_payment_method TEXT DEFAULT 'cash';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customer_offers ADD COLUMN deposit_date DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customer_offers ADD COLUMN reserved_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customer_offers ADD COLUMN reserved_by_user_id INTEGER;");
  } catch (e) {}

  // -------------------------------------------------------------
  // Customer Promotions & Discounts Campaigns
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS customer_promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      target_type TEXT NOT NULL DEFAULT 'all', -- 'all' | 'specific'
      customer_id INTEGER,
      discount_type TEXT NOT NULL DEFAULT 'percentage', -- 'percentage' | 'fixed'
      discount_value REAL NOT NULL,
      min_invoice_total REAL DEFAULT 0,
      max_discount_amount REAL,
      promo_code TEXT,
      start_date DATE,
      end_date DATE,
      usage_limit INTEGER,
      used_count INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_by_user_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id),
      FOREIGN KEY (created_by_user_id) REFERENCES users(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_promotions_target ON customer_promotions(target_type);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_promotions_cust ON customer_promotions(customer_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_promotions_active ON customer_promotions(is_active);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_promotions_code ON customer_promotions(promo_code);");
  } catch (e) {}

  // Safe migrations for customers target invoices count & milestone & multiple phones & target invoices amount
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN target_invoices_count INTEGER DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN milestone_notified_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN additional_phones TEXT;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN target_invoices_amount REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN location_basket TEXT;");
  } catch (e) {}

  // Default Print, Font, and Theme System Settings
  const defaultSettings = [
    { key: 'default_invoice_printer', val: 'thermal_80' },
    { key: 'default_barcode_printer', val: '38x25' },
    { key: 'print_auto_print', val: '0' },
    { key: 'print_show_barcode', val: '1' },
    { key: 'print_receipt_footer', val: 'شكراً لتعاملكم معنا • البضاعة المباعة ترد خلال 14 يوماً مع أصل الفاتورة' },
    { key: 'system_font', val: 'Cairo' },
    { key: 'system_theme', val: 'light' }
  ];

  for (const s of defaultSettings) {
    try {
      await db.runAsync(`
        INSERT OR IGNORE INTO system_settings (key, value, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
      `, [s.key, s.val]);
    } catch (e) {}
  }

  // -------------------------------------------------------------
  // Cash Drawer & Main Safe System (دفتر يومية الدرج والخزنة الرئيسية)
  // -------------------------------------------------------------
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS main_safe (
      id INTEGER PRIMARY KEY DEFAULT 1,
      balance REAL NOT NULL DEFAULT 0,
      cash_balance REAL NOT NULL DEFAULT 0,
      bank_balance REAL NOT NULL DEFAULT 0,
      vodafone_cash_balance REAL NOT NULL DEFAULT 0,
      instapay_balance REAL NOT NULL DEFAULT 0,
      notes TEXT,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  try {
    await db.runAsync("INSERT OR IGNORE INTO main_safe (id, balance, cash_balance) VALUES (1, 0, 0);");
  } catch (e) {}

  // 8. Bundle Installation Fees, Service Categories & Invoice Vehicle Stock Source Columns
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_fee REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_rep_commission REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN service_type TEXT DEFAULT 'general';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN stock_source TEXT DEFAULT 'main';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_name TEXT DEFAULT '';");
  } catch (e) {}

  // 9. Multi-Order Pause/Resume Columns on Trips
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_reason TEXT DEFAULT '';");
  } catch (e) {}


  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS cash_drawer_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      initial_cash REAL NOT NULL DEFAULT 0,
      current_cash REAL NOT NULL DEFAULT 0,
      last_reconciled DATETIME,
      last_reconciled_by TEXT
    );
  `);
  try {
    await db.runAsync("INSERT OR IGNORE INTO cash_drawer_settings (id, initial_cash, current_cash) VALUES (1, 0, 0);");
  } catch (e) {}

  // 8. Bundle Installation Fees, Service Categories & Invoice Vehicle Stock Source Columns
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_fee REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_rep_commission REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN service_type TEXT DEFAULT 'general';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN stock_source TEXT DEFAULT 'main';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_name TEXT DEFAULT '';");
  } catch (e) {}

  // 9. Multi-Order Pause/Resume Columns on Trips
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_reason TEXT DEFAULT '';");
  } catch (e) {}


  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS safe_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transfer_number TEXT UNIQUE NOT NULL,
      transfer_direction TEXT NOT NULL, -- 'drawer_to_safe' | 'safe_to_drawer'
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      requested_by_id INTEGER NOT NULL,
      requested_by_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', -- 'approved' | 'pending' | 'rejected' | 'modified'
      approved_by_id INTEGER,
      approved_by_name TEXT,
      approved_amount REAL,
      action_request_id INTEGER,
      rejection_reason TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS cash_drawer_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_number TEXT UNIQUE NOT NULL,
      transaction_type TEXT NOT NULL, -- 'inflow' | 'outflow'
      category TEXT NOT NULL,         -- 'sale', 'trip_settlement', 'customer_payment', 'safe_to_drawer', 'direct_deposit', 'expense', 'return', 'supplier_payment', 'drawer_to_safe', 'direct_withdrawal'
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash', -- 'cash', 'instapay', 'vodafone_cash', 'bank'
      drawer_balance_after REAL NOT NULL DEFAULT 0,
      safe_balance_after REAL,
      user_id INTEGER,
      user_name TEXT,
      reference_type TEXT, -- 'invoice', 'expense', 'return', 'transfer', 'manual', 'trip_settlement', 'customer_payment'
      reference_id TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_safe_transfers_status ON safe_transfers(status);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_safe_transfers_dir ON safe_transfers(transfer_direction);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_cash_drawer_date ON cash_drawer_transactions(created_at);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_cash_drawer_cat ON cash_drawer_transactions(category);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_cash_drawer_method ON cash_drawer_transactions(payment_method);");
  } catch (e) {}

  // --------------------------------------------------------------------------
  // EMPLOYEE ADVANCE REQUESTS & SALARY SETTLEMENTS
  // --------------------------------------------------------------------------
  try {
    await db.runAsync("ALTER TABLE employee_advances ADD COLUMN payment_method TEXT DEFAULT 'cash';");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE rep_expense_requests ADD COLUMN payment_method TEXT DEFAULT 'cash';");
  } catch (e) {}

  // 8. Bundle Installation Fees, Service Categories & Invoice Vehicle Stock Source Columns
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_fee REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_rep_commission REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN service_type TEXT DEFAULT 'general';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN stock_source TEXT DEFAULT 'main';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_name TEXT DEFAULT '';");
  } catch (e) {}

  // 9. Multi-Order Pause/Resume Columns on Trips
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_reason TEXT DEFAULT '';");
  } catch (e) {}


  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employee_advance_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      employee_id INTEGER,
      user_name TEXT,
      requested_amount REAL NOT NULL,
      approved_amount REAL,
      reason TEXT,
      preferred_payment_method TEXT DEFAULT 'cash',
      payment_method TEXT DEFAULT 'cash',
      status TEXT DEFAULT 'pending', -- 'pending' | 'approved' | 'modified' | 'rejected'
      admin_id INTEGER,
      admin_name TEXT,
      admin_notes TEXT,
      resolved_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS employee_salary_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      month TEXT NOT NULL,
      basic_salary REAL DEFAULT 0,
      total_commissions REAL DEFAULT 0,
      total_advances REAL DEFAULT 0,
      total_deductions REAL DEFAULT 0,
      net_salary REAL NOT NULL,
      paid_amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'cash', -- 'cash', 'safe', 'bank', 'vodafone_cash', 'instapay'
      payment_date DATE DEFAULT CURRENT_DATE,
      admin_id INTEGER,
      admin_name TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_advance_requests_user ON employee_advance_requests(user_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_advance_requests_status ON employee_advance_requests(status);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_salary_settlements_emp ON employee_salary_settlements(employee_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_salary_settlements_month ON employee_salary_settlements(month);");
  } catch (e) {}

  // --------------------------------------------------------------------------
  // ACTIVE / INACTIVE STATUS SYSTEM (العملاء، الموردين، والمنتجات مع سبب التغيير)
  // --------------------------------------------------------------------------
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN status TEXT DEFAULT 'active';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN status_note TEXT;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE customers ADD COLUMN status_updated_at DATETIME;");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE suppliers ADD COLUMN status TEXT DEFAULT 'active';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE suppliers ADD COLUMN status_note TEXT;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE suppliers ADD COLUMN status_updated_at DATETIME;");
  } catch (e) {}

  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN status TEXT DEFAULT 'active';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN status_note TEXT;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN status_updated_at DATETIME;");
  } catch (e) {}

  // 8. Bundle Installation Fees, Service Categories & Invoice Vehicle Stock Source Columns
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_fee REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_rep_commission REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN service_type TEXT DEFAULT 'general';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN stock_source TEXT DEFAULT 'main';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_name TEXT DEFAULT '';");
  } catch (e) {}

  // 9. Multi-Order Pause/Resume Columns on Trips
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_reason TEXT DEFAULT '';");
  } catch (e) {}


  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS status_change_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL, -- 'customer' | 'supplier' | 'product'
      entity_id INTEGER NOT NULL,
      old_status TEXT,
      new_status TEXT NOT NULL,
      reason TEXT,
      user_id INTEGER,
      user_name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_status_logs_entity ON status_change_logs(entity_type, entity_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_status_logs_created ON status_change_logs(created_at);");
  } catch (e) {}

  // ==========================================
  // Product Bundles (Baskets) & Per-Item Discounts
  // ==========================================
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS product_bundle_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bundle_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (bundle_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_bundle_items_bundle ON product_bundle_items(bundle_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_bundle_items_prod ON product_bundle_items(product_id);");
  } catch (e) {}

  // Per-item discounts in Sales (invoice_items)
  try {
    await db.runAsync("ALTER TABLE invoice_items ADD COLUMN discount_type TEXT DEFAULT 'fixed';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoice_items ADD COLUMN discount_percent REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoice_items ADD COLUMN discount_amount REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoice_items ADD COLUMN is_bundle INTEGER DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoice_items ADD COLUMN bundle_data TEXT;");
  } catch (e) {}

  // Per-item discounts in Purchases (purchase_items)
  try {
    await db.runAsync("ALTER TABLE purchase_items ADD COLUMN discount_type TEXT DEFAULT 'fixed';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE purchase_items ADD COLUMN discount_percent REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE purchase_items ADD COLUMN discount_amount REAL DEFAULT 0;");
  } catch (e) {}

  // ==========================================================================
  // Work Orders Revamp: Categories, Multi-Reps, Prepared/Confirmed & Piece-Rate
  // ==========================================================================
  // 1. Users additions (Piece-rate / Freelance Reps)
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN employment_type TEXT DEFAULT 'salary';"); // 'salary' | 'piece_rate'
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN default_commission_type TEXT DEFAULT 'fixed';"); // 'percent' | 'fixed'
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN default_commission_value REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN piece_rate_balance REAL DEFAULT 0;");
  } catch (e) {}

  // 2. Trips additions (Category, Status, Confirmation, Total)
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN category TEXT DEFAULT 'maintenance';"); // 'maintenance' | 'installation' | 'setup' | 'inspection'
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN work_order_status TEXT DEFAULT 'pending';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN total_amount REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN confirmed_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN confirmed_by INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN confirmed_by_name TEXT;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN assigned_reps_json TEXT;");
  } catch (e) {}

  // 3. Multi-Rep Junction Table with individual commission rules
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS trip_reps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL,
      rep_id INTEGER NOT NULL,
      commission_type TEXT DEFAULT 'fixed', -- 'percent' | 'fixed'
      commission_value REAL DEFAULT 0,
      commission_amount REAL DEFAULT 0,
      is_primary INTEGER DEFAULT 0,
      is_settled INTEGER DEFAULT 0,
      settled_at DATETIME,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_trip_reps_trip ON trip_reps(trip_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_trip_reps_rep ON trip_reps(rep_id);");
  } catch (e) {}

  // 4. Piece-rate instant payouts log
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS piece_rate_payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rep_id INTEGER NOT NULL,
      trip_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      commission_type TEXT,
      commission_value REAL,
      paid_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      paid_by INTEGER,
      paid_by_name TEXT,
      notes TEXT,
      FOREIGN KEY (rep_id) REFERENCES users(id),
      FOREIGN KEY (trip_id) REFERENCES trips(id)
    );
  `);

  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_piece_payouts_rep ON piece_rate_payouts(rep_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_piece_payouts_trip ON piece_rate_payouts(trip_id);");
  } catch (e) {}

  // 5. Multi-Vehicle Side Warehouses & Per-Vehicle Stock (v2026.12.04.1)
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS side_warehouses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      plate_number TEXT DEFAULT '',
      driver_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS side_warehouse_stock (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      warehouse_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(warehouse_id, product_id),
      FOREIGN KEY (warehouse_id) REFERENCES side_warehouses(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );
  `);

  try {
    await db.runAsync("ALTER TABLE product_serials ADD COLUMN side_warehouse_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE stock_requests ADD COLUMN side_warehouse_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE stock_requests ADD COLUMN to_side_warehouse_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE inventory_transfers ADD COLUMN side_warehouse_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE inventory_transfers ADD COLUMN to_side_warehouse_id INTEGER;");
  } catch (e) {}

  // Seed default vehicle & migrate legacy single side_stock_quantity rows
  try {
    const vehicleCountRow = await db.getAsync("SELECT COUNT(*) as cnt FROM side_warehouses");
    let defaultVehicleId = null;
    if ((vehicleCountRow?.cnt || 0) === 0) {
      const seedVeh = await db.runAsync(
        "INSERT INTO side_warehouses (name, plate_number, driver_name, notes, is_active) VALUES ('عربية التوزيع 1', '', '', 'المخزن الجانبي الافتراضي', 1)"
      );
      defaultVehicleId = seedVeh.lastID;
    } else {
      const firstVeh = await db.getAsync("SELECT id FROM side_warehouses ORDER BY id ASC LIMIT 1");
      defaultVehicleId = firstVeh?.id || 1;
    }

    if (defaultVehicleId) {
      const legacyProducts = await db.allAsync("SELECT id, side_stock_quantity FROM products WHERE COALESCE(side_stock_quantity, 0) > 0");
      for (const lp of legacyProducts) {
        const existingSumRow = await db.getAsync(
          "SELECT COALESCE(SUM(quantity), 0) as qty_sum FROM side_warehouse_stock WHERE product_id = ?",
          [lp.id]
        );
        if ((existingSumRow?.qty_sum || 0) === 0) {
          await db.runAsync(
            `INSERT INTO side_warehouse_stock (warehouse_id, product_id, quantity, updated_at)
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = excluded.quantity`,
            [defaultVehicleId, lp.id, Number(lp.side_stock_quantity) || 0]
          );
        }
      }
      await db.runAsync(
        "UPDATE product_serials SET side_warehouse_id = ? WHERE warehouse = 'side' AND side_warehouse_id IS NULL",
        [defaultVehicleId]
      );
    }
  } catch (e) {
    console.error('Migration side_warehouses warning:', e);
  }

  // 6. Work Order Vehicle Assignment & POS Invoice -> Work Order Workflow Columns
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN vehicle_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN vehicle_name TEXT DEFAULT '';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN stock_source TEXT DEFAULT 'main';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN linked_invoice_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN linked_invoice_number TEXT DEFAULT '';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trip_items ADD COLUMN from_invoice INTEGER DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN invoice_mode TEXT DEFAULT 'regular';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN linked_work_order_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN work_order_request_status TEXT;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE purchase_items ADD COLUMN side_allocations_json TEXT;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN commission_base TEXT DEFAULT 'sales';");
  } catch (e) {}

  // 7. Security Hardening Schema Additions (JWT revocation, WebAuthn challenge persistence, single-use action tokens)
  try {
    await db.runAsync("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE manager_action_requests ADD COLUMN consumed_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync(`
      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        challenge TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT 'auth',
        expires_at DATETIME NOT NULL,
        used_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );
    `);
  } catch (e) {}

  // 8. Bundle Installation Fees, Service Categories & Invoice Vehicle Stock Source Columns
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_fee REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN installation_rep_commission REAL DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE products ADD COLUMN service_type TEXT DEFAULT 'general';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN stock_source TEXT DEFAULT 'main';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN vehicle_name TEXT DEFAULT '';");
  } catch (e) {}

  // 9. Multi-Order Pause/Resume Columns on Trips
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN paused_reason TEXT DEFAULT '';");
  } catch (e) {}


  // 10. Partners Owner Flag & Admin Separation from Employees
  try {
    await db.runAsync("ALTER TABLE partners ADD COLUMN is_owner INTEGER DEFAULT 0;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE partners ADD COLUMN user_id INTEGER;");
  } catch (e) {}

  // Ensure Admin accounts are NEVER treated or counted as employees
  try {
    const adminLinkedEmps = await db.allAsync(
      "SELECT DISTINCT employee_id FROM users WHERE role = 'admin' AND employee_id IS NOT NULL"
    );
    await db.runAsync("UPDATE users SET employee_id = NULL WHERE role = 'admin' AND employee_id IS NOT NULL");

    for (const row of (adminLinkedEmps || [])) {
      const empId = Number(row.employee_id);
      if (!empId) continue;
      const otherUsers = await db.getAsync(
        "SELECT COUNT(*) as c FROM users WHERE employee_id = ? AND role != 'admin'",
        [empId]
      );
      if ((otherUsers?.c || 0) === 0) {
        const hasHistory = await db.getAsync(
          `SELECT
            (SELECT COUNT(*) FROM employee_commissions WHERE employee_id = ?) +
            (SELECT COUNT(*) FROM employee_advances WHERE employee_id = ?) +
            (SELECT COUNT(*) FROM employee_deductions WHERE employee_id = ?) +
            (SELECT COUNT(*) FROM employee_salary_settlements WHERE employee_id = ?) +
            (SELECT COUNT(*) FROM employee_leaves WHERE employee_id = ?) +
            (SELECT COUNT(*) FROM employee_attendance WHERE employee_id = ?) as total_refs`,
          [empId, empId, empId, empId, empId, empId]
        );
        if ((hasHistory?.total_refs || 0) === 0) {
          await db.runAsync("DELETE FROM employees WHERE id = ?", [empId]);
        }
      }
    }
  } catch (e) {
    console.error('Admin employee separation warning:', e);
  }

  // Ensure Primary Admin is registered as Project Owner & First Partner in partners table
  try {
    const primaryAdmin = await db.getAsync("SELECT id, name, phone FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1");
    if (primaryAdmin) {
      const existingOwner = await db.getAsync(
        "SELECT id FROM partners WHERE is_owner = 1 OR user_id = ? ORDER BY id ASC LIMIT 1",
        [primaryAdmin.id]
      );
      if (!existingOwner) {
        const allPartners = await db.allAsync("SELECT id, name, share_percentage FROM partners ORDER BY id ASC");
        const matchedByName = allPartners.find(
          p => p.name && primaryAdmin.name && p.name.trim().toLowerCase() === primaryAdmin.name.trim().toLowerCase()
        );
        if (matchedByName) {
          await db.runAsync(
            "UPDATE partners SET is_owner = 1, user_id = ? WHERE id = ?",
            [primaryAdmin.id, matchedByName.id]
          );
        } else {
          const allocatedShare = allPartners.reduce((sum, p) => sum + (Number(p.share_percentage) || 0), 0);
          const ownerShare = allPartners.length === 0
            ? 100
            : Math.max(0, Math.round((100 - allocatedShare) * 100) / 100);
          await db.runAsync(
            `INSERT INTO partners (name, phone, share_percentage, initial_capital, current_balance, notes, is_owner, user_id)
             VALUES (?, ?, ?, 0, 0, ?, 1, ?)`,
            [
              primaryAdmin.name || 'المدير العام (المالك)',
              primaryAdmin.phone || '',
              ownerShare,
              'مالك المشروع والشريك الأول',
              primaryAdmin.id
            ]
          );
        }
      }
    }
  } catch (e) {
    console.error('Owner partner seeding warning:', e);
  }

  // 11. Customer Signature on Delivery & Deferred Work-Order Invoice Payload
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN customer_signature TEXT DEFAULT '';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN pending_invoice_payload TEXT DEFAULT '';");
  } catch (e) {}

  // 12. Full Work Order Workflow: Preparation -> Confirmation -> Arrival Lock -> Stage Promotion
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN stage_history_json TEXT DEFAULT '[]';");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN dispatch_confirmed_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trips ADD COLUMN dispatch_confirmed_by INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trip_customers ADD COLUMN arrived_at DATETIME;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trip_customers ADD COLUMN arrived_lat REAL;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE trip_customers ADD COLUMN arrived_lng REAL;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE stock_requests ADD COLUMN trip_id INTEGER;");
  } catch (e) {}
  try {
    await db.runAsync("ALTER TABLE stock_requests ADD COLUMN serial_numbers TEXT DEFAULT NULL;");
  } catch (e) {}

  // 13. Multi-Method / Split Invoice Payments
  try {
    await db.runAsync("ALTER TABLE invoices ADD COLUMN payment_breakdown TEXT DEFAULT NULL;");
  } catch (e) {}
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS invoice_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      amount REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
    );
  `);
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_invoice_payments_inv ON invoice_payments(invoice_id);");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_invoice_payments_method ON invoice_payments(payment_method);");
  } catch (e) {}

  // 13.2 Official holidays: every other calendar day counts as a working day, so these are
  // the only days excluded from the automatic absence calculation.
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS company_holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      holiday_date DATE NOT NULL UNIQUE,
      name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 13.25 The manager's optional decision for an official holiday or a Friday.
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS workday_decisions (
      work_date DATE PRIMARY KEY,
      status TEXT NOT NULL,
      decided_by INTEGER,
      decided_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      note TEXT
    );
  `);

  // 13.3 Track whether a salary settlement was computed by the server or typed manually.
  try {
    await db.runAsync("ALTER TABLE employee_salary_settlements ADD COLUMN calculation_source TEXT DEFAULT 'manual'");
  } catch (e) {}

  // 13.4 Idempotency keys for money-moving POSTs (prevents duplicate invoices when a
  // response is lost and the client retries).
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      user_id INTEGER,
      endpoint TEXT,
      status TEXT NOT NULL DEFAULT 'in_progress',
      status_code INTEGER NOT NULL DEFAULT 200,
      response_json TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  try {
    await db.runAsync('ALTER TABLE idempotency_keys ADD COLUMN status_code INTEGER NOT NULL DEFAULT 200');
  } catch (e) {}
  try {
    await db.runAsync('CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys(created_at)');
  } catch (e) {}

  // 13.5 Self-service password reset requests (reps cannot reset by email — they are
  // reviewed and handled by an admin).
  await db.runAsync(`
    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      username TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      requested_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME,
      resolved_by INTEGER,
      admin_notes TEXT
    );
  `);
  try {
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_reset_requests_status ON password_reset_requests(status)");
    await db.runAsync("CREATE INDEX IF NOT EXISTS idx_reset_requests_user ON password_reset_requests(user_id)");
  } catch (e) {}

  // 14. Performance indexes for the hot transactional tables.
  // These tables had no indexes at all, so invoice lists, ledgers, trip trails and the
  // "latest position per rep" query all degraded into full table scans as data grew.
  const hotIndexes = [
    ['idx_invoices_customer', 'invoices(customer_id)'],
    ['idx_invoices_trip', 'invoices(trip_id)'],
    ['idx_invoices_rep', 'invoices(rep_id)'],
    ['idx_invoices_created', 'invoices(created_at)'],
    ['idx_invoice_items_invoice', 'invoice_items(invoice_id)'],
    ['idx_invoice_items_product', 'invoice_items(product_id)'],
    ['idx_trip_items_trip', 'trip_items(trip_id)'],
    ['idx_trip_items_product', 'trip_items(product_id)'],
    ['idx_location_logs_rep', 'location_logs(rep_id, id)'],
    ['idx_location_logs_trip', 'location_logs(trip_id, id)'],
    ['idx_customers_phone', 'customers(phone)'],
    ['idx_customer_payments_customer', 'customer_payments(customer_id)'],
    ['idx_customer_payments_invoice', 'customer_payments(invoice_id)'],
    ['idx_returns_customer', 'returns(customer_id)'],
    ['idx_returns_invoice', 'returns(invoice_id)'],
    ['idx_purchase_items_purchase', 'purchase_items(purchase_id)'],
    ['idx_products_barcode', 'products(barcode)'],
    ['idx_trips_rep_status', 'trips(rep_id, status)'],
    ['idx_trips_status', 'trips(status)']
  ];
  for (const [indexName, indexTarget] of hotIndexes) {
    try {
      await db.runAsync(`CREATE INDEX IF NOT EXISTS ${indexName} ON ${indexTarget}`);
    } catch (e) {
      console.warn(`تعذر إنشاء الفهرس ${indexName}:`, e.message);
    }
  }

  // 15. One-off repair: invoice inflows used to include money that was later collected
  // through customer_payments, which made the drawer count that cash twice.
  try {
    const { reconcileInvoiceDrawerFlow } = require('../utils/cashDrawerHelper');
    const drawerInvoices = await db.allAsync(`
      SELECT DISTINCT CAST(reference_id AS INTEGER) AS invoice_id
      FROM cash_drawer_transactions
      WHERE reference_type = 'invoice' AND reference_id IS NOT NULL
    `);
    let repairedDrawerRows = 0;
    for (const row of (drawerInvoices || [])) {
      if (!row || !row.invoice_id) continue;
      try {
        if (await reconcileInvoiceDrawerFlow(row.invoice_id)) repairedDrawerRows += 1;
      } catch (e) {
        console.warn(`تعذر تصحيح حركة الصندوق للفاتورة ${row.invoice_id}:`, e.message);
      }
    }
    if (repairedDrawerRows > 0) {
      console.log(`✅ تم تصحيح ${repairedDrawerRows} حركة صندوق كانت مكررة أو غير مطابقة`);
    }
  } catch (e) {
    console.warn('Cash drawer repair warning:', e.message);
  }

  await db.runAsync(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('db_schema_version', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `, [SCHEMA_VERSION]);
  console.log(`✅ تم التحقق من بنية قاعدة البيانات وتحديثها إلى الإصدار v${SCHEMA_VERSION}`);
}

module.exports = { db, initDB };

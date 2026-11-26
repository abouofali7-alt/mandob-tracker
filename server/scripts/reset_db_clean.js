const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, '..', 'data.db');
const dbWalPath = path.join(__dirname, '..', 'data.db-wal');
const dbShmPath = path.join(__dirname, '..', 'data.db-shm');

async function resetDatabase() {
  console.log('====================================================');
  console.log('🔄 بدء عملية تصفير وإعادة تهيئة قاعدة البيانات (Clean Reset)');
  console.log('====================================================');

  // 1. Delete physical files if exist
  for (const f of [dbPath, dbWalPath, dbShmPath]) {
    if (fs.existsSync(f)) {
      try {
        fs.unlinkSync(f);
        console.log(`🗑️ تم حذف الملف القديم: ${path.basename(f)}`);
      } catch (err) {
        console.warn(`⚠️ تعذر حذف ${path.basename(f)}: ${err.message}`);
      }
    }
  }

  // 2. Initialize fresh database schema
  console.log('🔨 جاري إنشاء الجداول والمؤشرات والفهارس من الصفر...');
  const { db, initDB } = require('../src/config/db');
  await initDB();
  console.log('✅ تم إنشاء كافة الجداول والمخطط البرمجي بنجاح!');

  // Temporarily disable foreign keys for clean setup
  await db.runAsync("PRAGMA foreign_keys = OFF;");

  // 3. Clear all transaction tables to ensure 100% clean slate
  const tablesToClear = [
    'invoices', 'invoice_items', 'returns', 'return_items', 'purchases', 'purchase_items',
    'purchase_returns', 'purchase_return_items', 'expenses', 'rep_expense_requests',
    'employee_advances', 'employee_advance_requests', 'employee_salary_settlements',
    'employee_leaves', 'overtime_requests', 'employee_commissions', 'employee_deductions',
    'employee_attendance', 'manager_action_requests', 'cash_drawer_transactions',
    'safe_transfers', 'customer_offers', 'customer_offer_items', 'promotions',
    'inventory_audits', 'side_warehouse_stock', 'product_serials', 'notifications',
    'customer_locations', 'customers', 'supplier_locations', 'suppliers', 'products',
    'employees'
  ];

  for (const tbl of tablesToClear) {
    try {
      await db.runAsync(`DELETE FROM ${tbl};`);
      await db.runAsync(`DELETE FROM sqlite_sequence WHERE name = ?;`, [tbl]);
    } catch (e) {}
  }

  // 4. Retrieve or create clean users
  console.log('👤 التحقق من الحسابات القياسية للتشغيل التجريبي...');
  let admin = await db.getAsync("SELECT * FROM users WHERE username = 'admin'");
  let rep1 = await db.getAsync("SELECT * FROM users WHERE username = 'rep1'");

  const adminPass = await bcrypt.hash('admin123', 10);
  const repPass = await bcrypt.hash('rep123', 10);
  const cashierPass = await bcrypt.hash('cashier123', 10);

  if (!admin) {
    const res = await db.runAsync(`
      INSERT INTO users (name, username, password_hash, role, phone, status)
      VALUES (?, 'admin', ?, 'admin', '01000000001', 'active')
    `, ['المدير العام', adminPass]);
    admin = { id: res.lastID, name: 'المدير العام', username: 'admin' };
  }

  if (!rep1) {
    const res = await db.runAsync(`
      INSERT INTO users (name, username, password_hash, role, phone, current_lat, current_lng, status)
      VALUES (?, 'rep1', ?, 'rep', '01123456789', 30.0444, 31.2357, 'active')
    `, ['أحمد المندوب', repPass]);
    rep1 = { id: res.lastID, name: 'أحمد المندوب', username: 'rep1' };
  }

  // Cashier user
  let cashier = await db.getAsync("SELECT * FROM users WHERE username = 'cashier'");
  const cashierPerms = JSON.stringify(['sales', 'returns', 'all-invoices', 'products']);
  if (!cashier) {
    const res = await db.runAsync(`
      INSERT INTO users (name, username, password_hash, role, phone, permissions, status)
      VALUES (?, 'cashier', ?, 'cashier', '01234567890', ?, 'active')
    `, ['كاشير الفرع', cashierPass, cashierPerms]);
    cashier = { id: res.lastID, name: 'كاشير الفرع', username: 'cashier' };
  }

  // 5. Seed Employees and link to users
  console.log('👔 جاري إنشاء ملفات الموظفين المرتبطة بالحسابات...');
  const empAdminRes = await db.runAsync(`
    INSERT INTO employees (code, name, national_id, phone, job_title, salary_type, basic_salary, allowed_leave_days, status)
    VALUES ('EMP-001', 'المدير العام', 'NAT-001-100001', '01000000001', 'المدير العام والتنفيذي', 'fixed', 10000, 21, 'active')
  `);
  await db.runAsync('UPDATE users SET employee_id = ? WHERE id = ?', [empAdminRes.lastID, admin.id]);

  const empRepRes = await db.runAsync(`
    INSERT INTO employees (code, name, national_id, phone, job_title, salary_type, basic_salary, sales_commission_percentage, allowed_leave_days, status)
    VALUES ('EMP-002', 'أحمد المندوب', 'NAT-002-100002', '01123456789', 'مندوب مبيعات وتوزيع', 'fixed', 4000, 2.5, 21, 'active')
  `);
  await db.runAsync('UPDATE users SET employee_id = ? WHERE id = ?', [empRepRes.lastID, rep1.id]);

  const empCashierRes = await db.runAsync(`
    INSERT INTO employees (code, name, national_id, phone, job_title, salary_type, basic_salary, allowed_leave_days, status)
    VALUES ('EMP-003', 'كاشير الفرع', 'NAT-003-100003', '01234567890', 'مسؤول الكاشير ونقطة البيع', 'fixed', 4500, 21, 'active')
  `);
  await db.runAsync('UPDATE users SET employee_id = ? WHERE id = ?', [empCashierRes.lastID, cashier.id]);

  // 6. Seed Sample Clean Products
  console.log('📦 جاري إضافة قائمة المنتجات النموذجية النظيفة...');
  const sampleProducts = [
    { code: 'PRD-101', name: 'شاشة سامسونج سمارت 43 بوصة FHD', category: 'شاشات', unit: 'شاشة', price: 8500, purchase_price: 7000, stock: 20 },
    { code: 'PRD-102', name: 'ريسيفر أندرويد 4K فائق الدقة', category: 'أجهزة ورسيفرات', unit: 'جهاز', price: 1200, purchase_price: 900, stock: 35 },
    { code: 'PRD-103', name: 'كابل HDMI عالي الجودة 3 متر', category: 'كابلات وإكسسوارات', unit: 'كابل', price: 150, purchase_price: 80, stock: 60 },
    { code: 'PRD-104', name: 'ماوس لاسلكي مريح قابل للشحن', category: 'كابلات وإكسسوارات', unit: 'قطعة', price: 280, purchase_price: 180, stock: 40 },
    { code: 'PRD-105', name: 'سماعة رأس بلوتوث محيطية عازلة للضوضاء', category: 'صوتيات', unit: 'قطعة', price: 750, purchase_price: 500, stock: 25 },
  ];

  for (const p of sampleProducts) {
    await db.runAsync(`
      INSERT INTO products (code, name, category, unit, unit_price, purchase_price, stock_quantity)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [p.code, p.name, p.category, p.unit, p.price, p.purchase_price, p.stock]);
  }

  // 7. Seed Clean Sample Customer & Supplier
  console.log('🏢 جاري إضافة عميل ومورد نموذجي للتجربة...');
  const custRes = await db.runAsync(`
    INSERT INTO customers (name, business_name, phone, address, notes)
    VALUES ('شركة الأمل للتجارة والتوريدات', 'مجموعة الأمل التجارية', '01012345678', 'القاهرة - المعادي شارع النصر', 'عميل تجريبي معتمد')
  `);
  await db.runAsync(`
    INSERT INTO customer_locations (customer_id, name, address, phone, is_default)
    VALUES (?, 'المقر الرئيسي - المعادي', 'القاهرة - المعادي شارع النصر', '01012345678', 1)
  `, [custRes.lastID]);

  const suppRes = await db.runAsync(`
    INSERT INTO suppliers (name, company_name, phone, address, notes)
    VALUES ('المؤسسة الهندسية للأجهزة', 'الهندسية للتجارة والتوزيع', '01198765432', 'القاهرة - باب اللوق', 'مورد رئيسي معتمد')
  `);
  await db.runAsync(`
    INSERT INTO supplier_locations (supplier_id, name, address, phone, is_default)
    VALUES (?, 'المستودع الرئيسي - باب اللوق', 'القاهرة - باب اللوق', '01198765432', 1)
  `, [suppRes.lastID]);

  // 8. Financial Foundations (الخزنة، الدرج، رحلة الكاشير)
  console.log('💰 تهيئة الخزنة الرئيسية والدرج النقدي ورحلة الكاشير...');
  await db.runAsync("INSERT OR REPLACE INTO main_safe (id, balance, cash_balance) VALUES (1, 0, 0);");
  await db.runAsync("INSERT OR REPLACE INTO cash_drawer_settings (id, initial_cash, current_cash) VALUES (1, 0, 0);");
  await db.runAsync("INSERT OR REPLACE INTO trips (id, rep_id, status, notes) VALUES (0, ?, 'completed', 'مبيعات الكاشير المباشرة')", [admin.id]);

  // Re-enable foreign keys
  await db.runAsync("PRAGMA foreign_keys = ON;");

  console.log('====================================================');
  console.log('✨ اكتمل تصفير وإعادة تهيئة قاعدة البيانات بنجاح 100%!');
  console.log('====================================================');
  console.log('بيانات تسجيل الدخول الجاهزة للاختبار:');
  console.log('1. المدير العام: admin / admin123 (صلاحيات كاملة + ملف موظف EMP-001)');
  console.log('2. المندوب:       rep1 / rep123   (واجهة المندوب + ملف موظف EMP-002)');
  console.log('3. الكاشير:       cashier / cashier123 (صلاحيات نقطة البيع + ملف موظف EMP-003)');
  console.log('====================================================');
}

resetDatabase()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('❌ خطأ أثناء تصفير قاعدة البيانات:', err);
    process.exit(1);
  });

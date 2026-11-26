const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { db, initDB } = require('./src/config/db');

async function resetDatabase() {
  console.log('========================================================');
  console.log('🔄 جاري البدء في إعادة ضبط الداتا بيز بالكامل (Database Reset)');
  console.log('========================================================\n');

  // 1. Temporarily disable foreign keys
  await db.runAsync('PRAGMA foreign_keys = OFF;');

  // 2. Fetch all tables from database
  const tables = await db.allAsync(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  console.log(`تم العثور على ${tables.length} جدول في قاعدة البيانات.`);

  // 3. Drop all tables
  for (const t of tables) {
    try {
      await db.runAsync(`DROP TABLE IF EXISTS "${t.name}";`);
    } catch (e) {
      console.warn(`تحذير أثناء مسح جدول ${t.name}:`, e.message);
    }
  }
  console.log('✅ تم مسح كافة الجداول السابقة بنجاح.');

  // 4. Keep foreign keys OFF during creation and seeding
  await db.runAsync('PRAGMA foreign_keys = OFF;');

  // 5. Run initDB() to recreate all tables with fresh schemas and migrations
  console.log('⚙️ جاري إنشاء جداول المخطط الجديد وتشغيل كافة الهجرات (initDB)...');
  await initDB();
  console.log('✅ تم إنشاء بنية الجداول الحديثة بنجاح.');

  // Ensure foreign keys stay OFF during seeding
  await db.runAsync('PRAGMA foreign_keys = OFF;');

  // 6. Seed System Settings
  console.log('⚙️ جاري ضبط الإعدادات العامة للمتجر والنظام...');
  const settings = [
    { key: 'store_name', value: 'المقر الرئيسي / المخزن العام' },
    { key: 'store_phone', value: '01099998888' },
    { key: 'store_address', value: 'شارع جامعة الدول العربية، المهندسين، الجيزة، مصر' },
    { key: 'store_lat', value: '30.050556' },
    { key: 'store_lng', value: '31.206944' },
    { key: 'work_start_time', value: '09:00' },
    { key: 'work_end_time', value: '17:00' },
    { key: 'late_grace_minutes', value: '15' },
    { key: 'clock_out_lockout_enabled', value: '1' },
    { key: 'default_invoice_printer', value: 'thermal_80' },
    { key: 'default_barcode_printer', value: '38x25' },
    { key: 'print_show_barcode', value: '1' },
    { key: 'system_theme', value: 'light' },
    { key: 'system_font', value: 'Cairo' },
    { key: 'print_receipt_footer', value: 'شكراً لتعاملكم معنا • البضاعة المباعة ترد خلال 14 يوماً مع أصل الفاتورة' }
  ];

  for (const s of settings) {
    await db.runAsync(
      `INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP);`,
      [s.key, s.value]
    );
  }

  // 7. Seed Main Safe
  await db.runAsync(
    `INSERT OR REPLACE INTO main_safe (id, balance, cash_balance, bank_balance, vodafone_cash_balance, instapay_balance, notes)
     VALUES (1, 25000, 20000, 5000, 0, 0, 'رصيد افتتاحي للخزينة بعد إعادة الضبط');`
  );

  // 8. Seed Categories
  console.log('⚙️ جاري إضافة الأقسام والتصنيفات...');
  const categories = [
    'أجهزة وإلكترونيات',
    'كاميرات مراقبة وشبكات',
    'كابلات وتوصيلات',
    'قطع غيار ومستلزمات',
    'خدمات صيانة ومصنعية'
  ];
  for (const cat of categories) {
    await db.runAsync(`INSERT INTO categories (name, type) VALUES (?, 'category');`, [cat]);
  }

  // 9. Seed Users (Admin + Salary Rep + Piece-rate Reps + Cashier)
  console.log('⚙️ جاري إنشاء حسابات المستخدمين والمناديب...');
  const pass123 = await bcrypt.hash('admin123', 10);
  const repPass = await bcrypt.hash('rep123', 10);
  const cashPass = await bcrypt.hash('cashier123', 10);

  // Reset any previous users
  await db.runAsync('DELETE FROM users;');

  // Admin
  await db.runAsync(
    `INSERT INTO users (id, name, username, password_hash, role, phone, status, employment_type, piece_rate_balance)
     VALUES (1, 'المدير العام', 'admin', ?, 'admin', '01000000001', 'active', 'salary', 0);`,
    [pass123]
  );

  // Rep 1 (Salary)
  await db.runAsync(
    `INSERT INTO users (id, name, username, password_hash, role, phone, status, employment_type, default_commission_type, default_commission_value, piece_rate_balance, current_lat, current_lng)
     VALUES (2, 'أحمد المندوب', 'rep1', ?, 'rep', '01123456789', 'active', 'salary', 'fixed', 50, 0, 30.0444, 31.2357);`,
    [repPass]
  );

  // Rep 2 (Piece-rate / بالقطعة - 15% عمولة)
  await db.runAsync(
    `INSERT INTO users (id, name, username, password_hash, role, phone, status, employment_type, default_commission_type, default_commission_value, piece_rate_balance, current_lat, current_lng)
     VALUES (3, 'محمود الفني (بالقطعة)', 'rep2', ?, 'rep', '01055554433', 'active', 'piece_rate', 'percent', 15, 0, 30.0500, 31.2400);`,
    [repPass]
  );

  // Rep 3 (Piece-rate / بالقطعة - 150 ج.م ثابتة)
  await db.runAsync(
    `INSERT INTO users (id, name, username, password_hash, role, phone, status, employment_type, default_commission_type, default_commission_value, piece_rate_balance, current_lat, current_lng)
     VALUES (4, 'كريم فني تركيبات (بالقطعة)', 'rep3', ?, 'rep', '01288887766', 'active', 'piece_rate', 'fixed', 150, 0, 30.0600, 31.2200);`,
    [repPass]
  );

  // Cashier
  await db.runAsync(
    `INSERT INTO users (id, name, username, password_hash, role, phone, status, employment_type, piece_rate_balance)
     VALUES (5, 'كاشير الفرع', 'cashier', ?, 'cashier', '01022223344', 'active', 'salary', 0);`,
    [cashPass]
  );

  // 10. Seed Products (Physical & Serialized Items)
  console.log('⚙️ جاري إضافة المنتجات والأصناف المادية...');
  const products = [
    {
      code: 'PRD-101',
      name: 'شاشة سامسونج سمارت 43 بوصة FHD',
      category: 'أجهزة وإلكترونيات',
      unit: 'شاشة',
      unit_price: 8500,
      wholesale_price: 8100,
      purchase_price: 7600,
      stock_quantity: 15,
      has_serial: 1,
      item_type: 'product',
      barcode: '622101000101'
    },
    {
      code: 'PRD-102',
      name: 'كاميرا مراقبة هيكفيجن 5 ميجا دقة فائقة',
      category: 'كاميرات مراقبة وشبكات',
      unit: 'كاميرا',
      unit_price: 1200,
      wholesale_price: 1100,
      purchase_price: 950,
      stock_quantity: 25,
      has_serial: 1,
      item_type: 'product',
      barcode: '622101000102'
    },
    {
      code: 'PRD-103',
      name: 'جهاز تسجيل شبكي NVR هيكفيجن 8 قنوات',
      category: 'كاميرات مراقبة وشبكات',
      unit: 'جهاز',
      unit_price: 2800,
      wholesale_price: 2600,
      purchase_price: 2300,
      stock_quantity: 10,
      has_serial: 1,
      item_type: 'product',
      barcode: '622101000103'
    },
    {
      code: 'PRD-104',
      name: 'ريسيفر أندرويد 4K فائق الدقة',
      category: 'أجهزة وإلكترونيات',
      unit: 'جهاز',
      unit_price: 1300,
      wholesale_price: 1200,
      purchase_price: 1050,
      stock_quantity: 20,
      has_serial: 1,
      item_type: 'product',
      barcode: '622101000104'
    },
    {
      code: 'PRD-105',
      name: 'كابل HDMI عالي السرعة 3 متر 4K',
      category: 'كابلات وتوصيلات',
      unit: 'قطعة',
      unit_price: 150,
      wholesale_price: 120,
      purchase_price: 90,
      stock_quantity: 50,
      has_serial: 0,
      item_type: 'product',
      barcode: '622101000105'
    },
    {
      code: 'PRD-106',
      name: 'لفة كابل شبكة Cat6 نحاس نقي 305 متر',
      category: 'كابلات وتوصيلات',
      unit: 'لفة',
      unit_price: 2100,
      wholesale_price: 1950,
      purchase_price: 1750,
      stock_quantity: 12,
      has_serial: 0,
      item_type: 'product',
      barcode: '622101000106'
    },
    {
      code: 'PRD-107',
      name: 'محول طاقة مركزي Power Supply 12V 10A',
      category: 'قطع غيار ومستلزمات',
      unit: 'محول',
      unit_price: 450,
      wholesale_price: 400,
      purchase_price: 320,
      stock_quantity: 30,
      has_serial: 0,
      item_type: 'product',
      barcode: '622101000107'
    }
  ];

  const productIds = {};
  for (const p of products) {
    const res = await db.runAsync(
      `INSERT INTO products (code, name, category, unit, unit_price, wholesale_price, purchase_price, stock_quantity, has_serial, item_type, barcode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [p.code, p.name, p.category, p.unit, p.unit_price, p.wholesale_price, p.purchase_price, p.stock_quantity, p.has_serial, p.item_type, p.barcode]
    );
    productIds[p.code] = res.lastID;
  }

  // 11. Seed Serials for Serialized Products
  console.log('⚙️ جاري توليد أرقام السيريال للأجهزة في المخزن...');
  // Serials for TV (15 units)
  for (let i = 1; i <= 15; i++) {
    const sn = `SN-SAM-TV-${1000 + i}`;
    await db.runAsync(
      `INSERT INTO product_serials (product_id, serial_number, status, warehouse) VALUES (?, ?, 'in_stock', 'main');`,
      [productIds['PRD-101'], sn]
    );
  }
  // Serials for Cameras (25 units)
  for (let i = 1; i <= 25; i++) {
    const sn = `SN-HIK-CAM-${2000 + i}`;
    await db.runAsync(
      `INSERT INTO product_serials (product_id, serial_number, status, warehouse) VALUES (?, ?, 'in_stock', 'main');`,
      [productIds['PRD-102'], sn]
    );
  }
  // Serials for NVR (10 units)
  for (let i = 1; i <= 10; i++) {
    const sn = `SN-HIK-NVR-${3000 + i}`;
    await db.runAsync(
      `INSERT INTO product_serials (product_id, serial_number, status, warehouse) VALUES (?, ?, 'in_stock', 'main');`,
      [productIds['PRD-103'], sn]
    );
  }
  // Serials for Receiver (20 units)
  for (let i = 1; i <= 20; i++) {
    const sn = `SN-AND-REC-${4000 + i}`;
    await db.runAsync(
      `INSERT INTO product_serials (product_id, serial_number, status, warehouse) VALUES (?, ?, 'in_stock', 'main');`,
      [productIds['PRD-104'], sn]
    );
  }

  // 12. Seed Services (Maintenance, Installation, Setup, Inspection)
  console.log('⚙️ جاري إضافة خدمات الصيانة والتركيب والمعاينات...');
  const services = [
    {
      code: 'SRV-01',
      name: 'مصنعية صيانة وإصلاح بوردة شاشة',
      category: 'خدمات صيانة ومصنعية',
      unit: 'خدمة',
      unit_price: 350,
      stock_quantity: 0,
      has_serial: 0,
      item_type: 'service'
    },
    {
      code: 'SRV-02',
      name: 'مصنعية فحص وبرمجة جهاز DVR / NVR',
      category: 'خدمات صيانة ومصنعية',
      unit: 'خدمة',
      unit_price: 250,
      stock_quantity: 0,
      has_serial: 0,
      item_type: 'service'
    },
    {
      code: 'SRV-03',
      name: 'مصنعية تركيب وبرمجة كاميرات مراقبة',
      category: 'خدمات صيانة ومصنعية',
      unit: 'خدمة',
      unit_price: 500,
      stock_quantity: 0,
      has_serial: 0,
      item_type: 'service'
    },
    {
      code: 'SRV-04',
      name: 'مصنعية معاينة موقع ورفع مقاسات وتخطيط',
      category: 'خدمات صيانة ومصنعية',
      unit: 'خدمة',
      unit_price: 150,
      stock_quantity: 0,
      has_serial: 0,
      item_type: 'service'
    },
    {
      code: 'SRV-05',
      name: 'مصنعية تمديد شبكة وتجهيزات كابلات',
      category: 'خدمات صيانة ومصنعية',
      unit: 'خدمة',
      unit_price: 400,
      stock_quantity: 0,
      has_serial: 0,
      item_type: 'service'
    }
  ];

  for (const s of services) {
    await db.runAsync(
      `INSERT INTO products (code, name, category, unit, unit_price, stock_quantity, has_serial, item_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [s.code, s.name, s.category, s.unit, s.unit_price, s.stock_quantity, s.has_serial, s.item_type]
    );
  }

  // 13. Seed Product Bundle (سلة منتجات كاملة)
  console.log('⚙️ جاري إضافة سلة باقة المراقبة المتكاملة...');
  const bundleRes = await db.runAsync(
    `INSERT INTO products (code, name, category, unit, unit_price, stock_quantity, has_serial, item_type)
     VALUES ('BND-CAM-01', 'باقة المراقبة الذكية المتكاملة (4 كاميرات + NVR + كابلات + محول)', 'كاميرات مراقبة وشبكات', 'باقة', 8500, 0, 0, 'bundle');`
  );
  const bundleId = bundleRes.lastID;

  // Bundle Items
  await db.runAsync(
    `INSERT INTO product_bundle_items (bundle_id, product_id, quantity) VALUES
     (?, ?, 4),
     (?, ?, 1),
     (?, ?, 1),
     (?, ?, 1);`,
    [bundleId, productIds['PRD-102'], bundleId, productIds['PRD-103'], bundleId, productIds['PRD-106'], bundleId, productIds['PRD-107']]
  );

  // 14. Seed Customers & Multiple Locations
  console.log('⚙️ جاري إضافة بيانات العملاء ومواقع الفروع بالإحداثيات...');
  const customers = [
    {
      name: 'المهندس مصطفى كامل',
      business_name: 'شركة النور للحلول والأنظمة',
      phone: '01011112233',
      address: 'شارع محيي الدين أبو العز، المهندسين، الجيزة',
      latitude: 30.0489,
      longitude: 31.2014,
      locations: [
        { name: 'المقر الرئيسي (المهندسين)', address: 'شارع محيي الدين أبو العز، المهندسين', phone: '01011112233', lat: 30.0489, lng: 31.2014, is_default: 1 },
        { name: 'فرع مخازن أكتوبر', address: 'المنطقة الصناعية الثالثة، 6 أكتوبر', phone: '01011112234', lat: 29.9320, lng: 30.9150, is_default: 0 }
      ]
    },
    {
      name: 'الحاج محمود الفاخر',
      business_name: 'سوبر ماركت الفاخر ماركت',
      phone: '01122223344',
      address: 'شارع النصر، المعادي الجديدة، القاهرة',
      latitude: 29.9800,
      longitude: 31.2950,
      locations: [
        { name: 'الفرع الرئيسي (المعادي)', address: 'شارع النصر، المعادي الجديدة', phone: '01122223344', lat: 29.9800, lng: 31.2950, is_default: 1 },
        { name: 'فرع زهراء المعادي', address: 'زهراء المعادي بالقرب من كارفور', phone: '01122223345', lat: 29.9710, lng: 31.3120, is_default: 0 }
      ]
    },
    {
      name: 'الدكتور أحمد الشناوي',
      business_name: 'صيدلية الحياة الكبرى',
      phone: '01233334455',
      address: 'شارع مصطفى النحاس، مدينة نصر، القاهرة',
      latitude: 30.0550,
      longitude: 31.3450,
      locations: [
        { name: 'فرع مدينة نصر', address: 'شارع مصطفى النحاس، مدينة نصر', phone: '01233334455', lat: 30.0550, lng: 31.3450, is_default: 1 }
      ]
    },
    {
      name: 'الأستاذة رانيا مراد',
      business_name: 'مستشفى الشروق التخصصي',
      phone: '01044445566',
      address: 'شارع مصدق، الدقي، الجيزة',
      latitude: 30.0400,
      longitude: 31.2100,
      locations: [
        { name: 'المبنى الرئيسي والعيادات', address: 'شارع مصدق، الدقي', phone: '01044445566', lat: 30.0400, lng: 31.2100, is_default: 1 }
      ]
    }
  ];

  for (const c of customers) {
    const custRes = await db.runAsync(
      `INSERT INTO customers (name, business_name, phone, address, latitude, longitude, balance, status)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'active');`,
      [c.name, c.business_name, c.phone, c.address, c.latitude, c.longitude]
    );
    const cId = custRes.lastID;

    for (const loc of c.locations) {
      await db.runAsync(
        `INSERT INTO customer_locations (customer_id, name, address, phone, latitude, longitude, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        [cId, loc.name, loc.address, loc.phone, loc.lat, loc.lng, loc.is_default]
      );
    }
  }

  // 15. Seed Suppliers & Locations
  console.log('⚙️ جاري إضافة الموردين ومستودعاتهم...');
  const suppliers = [
    {
      name: 'شركة القاهرة للتوكيلات واستيراد الكاميرات',
      company_name: 'القاهرة للتوكيلات التجارية',
      phone: '01055556677',
      address: 'شارع البستان، وسط البلد، القاهرة',
      balance: 0,
      status: 'active',
      locations: [
        { name: 'المقر الرئيسي / المعرض', address: 'شارع البستان، وسط البلد', phone: '01055556677', is_default: 1 }
      ]
    },
    {
      name: 'المتحدة لمهمات الشبكات والأسلاك',
      company_name: 'المتحدة للتوزيع والشبكات',
      phone: '01166667788',
      address: 'منطقة مخازن قليوب، طريق مصر إسكندرية الزراعي',
      balance: 0,
      status: 'active',
      locations: [
        { name: 'المستودع الرئيسي', address: 'طريق مصر إسكندرية الزراعي', phone: '01166667788', is_default: 1 }
      ]
    }
  ];

  for (const s of suppliers) {
    const supRes = await db.runAsync(
      `INSERT INTO suppliers (name, company_name, phone, address, balance, status)
       VALUES (?, ?, ?, ?, ?, ?);`,
      [s.name, s.company_name, s.phone, s.address, s.balance, s.status]
    );
    const sId = supRes.lastID;

    for (const loc of s.locations) {
      await db.runAsync(
        `INSERT INTO supplier_locations (supplier_id, name, address, phone, is_default)
         VALUES (?, ?, ?, ?, ?);`,
        [sId, loc.name, loc.address, loc.phone, loc.is_default]
      );
    }
  }

  // 16. Re-enable foreign keys
  await db.runAsync('PRAGMA foreign_keys = ON;');

  console.log('\n========================================================');
  console.log('🎉 اكتملت إعادة ضبط وتأسيس قاعدة البيانات بنجاح 100%!');
  console.log('========================================================');
  console.log('الحسابات الجاهزة للتجربة:');
  console.log('1. المدير العام: admin / admin123');
  console.log('2. مندوب براتب شهري: rep1 / rep123');
  console.log('3. مندوب بالقطعة (عمولة 15%): rep2 / rep123');
  console.log('4. مندوب بالقطعة (عمولة 150 ج.م ثابتة): rep3 / rep123');
  console.log('5. كاشير الفرع: cashier / cashier123');
  console.log('========================================================\n');
}

resetDatabase()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ خطأ أثناء إعادة ضبط الداتا بيز:', err);
    process.exit(1);
  });

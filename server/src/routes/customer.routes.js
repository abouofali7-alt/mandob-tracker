const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission, requireScopedActionToken } = require('../middleware/auth');
const { reconcileInvoiceDrawerFlow } = require('../utils/cashDrawerHelper');

const requireCustomersManage = requireAdminOrPermission('customers');
const requireCustomerAction = requireScopedActionToken({ actionTypes: ['edit', 'delete'], resourceNames: ['عميل', 'customer'] });

// Helper to get all location baskets
async function getLocationBasketsList() {
  try {
    const settingRow = await db.getAsync("SELECT value FROM system_settings WHERE key = 'customer_location_baskets'");
    let baskets = [];
    if (settingRow && settingRow.value) {
      try {
        baskets = JSON.parse(settingRow.value);
      } catch (e) {
        baskets = [];
      }
    }
    // Also include any baskets already assigned in customers table
    const distinctBaskets = await db.allAsync(
      "SELECT DISTINCT location_basket FROM customers WHERE location_basket IS NOT NULL AND location_basket != ''"
    );
    for (const row of distinctBaskets) {
      if (row.location_basket && !baskets.includes(row.location_basket)) {
        baskets.push(row.location_basket);
      }
    }
    return Array.from(new Set(baskets.filter(Boolean)));
  } catch (err) {
    console.error('Error fetching location baskets:', err);
    return [];
  }
}

async function saveLocationBasketsList(baskets) {
  try {
    const unique = Array.from(new Set(baskets.filter(Boolean)));
    const existing = await db.getAsync("SELECT key FROM system_settings WHERE key = 'customer_location_baskets'");
    if (existing) {
      await db.runAsync("UPDATE system_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'customer_location_baskets'", [JSON.stringify(unique)]);
    } else {
      await db.runAsync("INSERT INTO system_settings (key, value) VALUES ('customer_location_baskets', ?)", [JSON.stringify(unique)]);
    }
    return unique;
  } catch (err) {
    console.error('Error saving location baskets:', err);
    return [];
  }
}

// GET /api/customers/baskets - List all defined location baskets
router.get('/baskets', verifyToken, async (req, res) => {
  try {
    const baskets = await getLocationBasketsList();
    res.json({ success: true, baskets });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب سلات المواقع' });
  }
});

// POST /api/customers/baskets - Create a new location basket
router.post('/baskets', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'اسم سلة الموقع مطلوب' });
    }
    const cleanName = name.trim();
    const baskets = await getLocationBasketsList();
    if (!baskets.includes(cleanName)) {
      baskets.push(cleanName);
      await saveLocationBasketsList(baskets);
    }
    res.json({ success: true, message: 'تم إضافة سلة الموقع بنجاح', baskets, basket: cleanName });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في إنشاء سلة الموقع' });
  }
});

// PUT /api/customers/baskets/rename - Rename a location basket
router.put('/baskets/rename', verifyToken, requireAdmin, async (req, res) => {
  try {
    const old_name = req.body.old_name || req.body.oldName;
    const new_name = req.body.new_name || req.body.newName;
    if (!old_name || !new_name || !new_name.trim()) {
      return res.status(400).json({ success: false, message: 'الاسم الحالي والاسم الجديد مطلوبان' });
    }
    const cleanOld = old_name.trim();
    const cleanNew = new_name.trim();

    let baskets = await getLocationBasketsList();
    baskets = baskets.map(b => b === cleanOld ? cleanNew : b);
    await saveLocationBasketsList(baskets);

    await db.runAsync(
      "UPDATE customers SET location_basket = ? WHERE location_basket = ?",
      [cleanNew, cleanOld]
    );

    res.json({ success: true, message: 'تم تعديل اسم السلة بنجاح', baskets });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تعديل سلة الموقع' });
  }
});

// DELETE /api/customers/baskets/:name - Delete a location basket
router.delete('/baskets/:name', verifyToken, requireAdmin, async (req, res) => {
  try {
    const nameToDelete = decodeURIComponent(req.params.name).trim();
    let baskets = await getLocationBasketsList();
    baskets = baskets.filter(b => b !== nameToDelete);
    await saveLocationBasketsList(baskets);

    await db.runAsync(
      "UPDATE customers SET location_basket = NULL WHERE location_basket = ?",
      [nameToDelete]
    );

    res.json({ success: true, message: 'تم حذف سلة الموقع بنجاح', baskets });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في حذف سلة الموقع' });
  }
});

// POST /api/customers/baskets/bulk-assign - Bulk assign customers to a location basket
router.post('/baskets/bulk-assign', verifyToken, requireAdmin, async (req, res) => {
  try {
    const customer_ids = req.body.customer_ids || req.body.customerIds;
    const basket_name = req.body.basket_name !== undefined ? req.body.basket_name : req.body.location_basket;
    if (!Array.isArray(customer_ids) || customer_ids.length === 0) {
      return res.status(400).json({ success: false, message: 'يرجى اختيار عملاء لتخصيصهم للسلة' });
    }

    const cleanBasket = basket_name && basket_name.trim() ? basket_name.trim() : null;
    const placeholders = customer_ids.map(() => '?').join(',');

    await db.runAsync(
      `UPDATE customers SET location_basket = ? WHERE id IN (${placeholders})`,
      [cleanBasket, ...customer_ids]
    );

    if (cleanBasket) {
      const baskets = await getLocationBasketsList();
      if (!baskets.includes(cleanBasket)) {
        baskets.push(cleanBasket);
        await saveLocationBasketsList(baskets);
      }
    }

    res.json({ success: true, message: 'تم تعيين العملاء للسلة بنجاح', updated_count: customer_ids.length });
  } catch (err) {
    console.error('Error bulk assigning basket:', err);
    res.status(500).json({ success: false, message: 'خطأ في تعيين العملاء للسلة' });
  }
});

// GET /api/customers (Admin & Rep)
router.get('/', verifyToken, async (req, res) => {
  try {
    const customers = await db.allAsync(`
      SELECT c.*,
             (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) as invoices_count,
             (SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE customer_id = c.id) as total_invoices_amount,
             (SELECT GROUP_CONCAT(DISTINCT p.category)
              FROM invoices i
              JOIN invoice_items ii ON i.id = ii.invoice_id
              JOIN products p ON ii.product_id = p.id
              WHERE i.customer_id = c.id AND p.category IS NOT NULL AND p.category != '') as purchased_categories
      FROM customers c
      ORDER BY c.id ASC
    `);
    const allLocations = await db.allAsync('SELECT * FROM customer_locations ORDER BY is_default DESC, id ASC');

    const locMap = {};
    for (const loc of allLocations) {
      if (!locMap[loc.customer_id]) locMap[loc.customer_id] = [];
      locMap[loc.customer_id].push(loc);
    }

    const formattedCustomers = customers.map(c => {
      c.locations = locMap[c.id] || [];
      if (c.locations.length === 0) {
        c.locations = [{
          id: null,
          customer_id: c.id,
          name: 'المقر الرئيسي',
          address: c.address || '',
          phone: c.phone || '',
          latitude: c.latitude || null,
          longitude: c.longitude || null,
          is_default: 1
        }];
      }
      return formatCustomerObj(c);
    });

    const [location_baskets, productCategoriesRaw] = await Promise.all([
      getLocationBasketsList(),
      db.allAsync("SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' ORDER BY category ASC")
    ]);

    const product_categories = productCategoriesRaw.map(r => r.category).filter(Boolean);

    res.json({
      success: true,
      customers: formattedCustomers,
      location_baskets,
      product_categories
    });
  } catch (err) {
    console.error('Error fetching customers:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات العملاء' });
  }
});

// Helper to format a single customer
function formatCustomerObj(c) {
  if (!c) return null;
  let parsedPhones = [];
  if (c.additional_phones) {
    try {
      parsedPhones = typeof c.additional_phones === 'string'
        ? (c.additional_phones.trim().startsWith('[') ? JSON.parse(c.additional_phones) : c.additional_phones.split(',').map(s => s.trim()).filter(Boolean))
        : (Array.isArray(c.additional_phones) ? c.additional_phones : []);
    } catch (e) {
      parsedPhones = [];
    }
  }

  let parsedCategories = [];
  if (c.purchased_categories) {
    parsedCategories = typeof c.purchased_categories === 'string'
      ? c.purchased_categories.split(',').map(s => s.trim()).filter(Boolean)
      : (Array.isArray(c.purchased_categories) ? c.purchased_categories : []);
  }

  const invCount = Number(c.invoices_count) || 0;
  const invTotal = Number(c.total_invoices_amount) || 0;
  const tgtCount = Number(c.target_invoices_count) || 0;
  const tgtAmount = Number(c.target_invoices_amount) || 0;

  return {
    ...c,
    status: c.status || 'active',
    status_note: c.status_note || '',
    status_updated_at: c.status_updated_at || null,
    additional_phones: parsedPhones,
    phones: [c.phone, ...parsedPhones].filter(Boolean),
    purchased_categories: Array.from(new Set(parsedCategories)),
    location_basket: c.location_basket || '',
    is_offer_eligible: (tgtCount > 0 && invCount >= tgtCount) || (tgtAmount > 0 && invTotal >= tgtAmount)
  };
}

// POST /api/customers
router.post('/', verifyToken, async (req, res) => {
  const { 
    name, 
    business_name, 
    phone, 
    additional_phones, 
    address, 
    latitude, 
    longitude, 
    notes, 
    initial_balance, 
    balance,
    target_invoices_count = 0,
    target_invoices_amount = 0,
    location_basket = '',
    status = 'active',
    status_note = ''
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: 'اسم المسؤول / العميل مطلوب' });
  }

  const cleanName = name.trim();
  const cleanBusinessName = business_name ? business_name.trim() : '';
  const cleanBasket = location_basket ? location_basket.trim() : '';
  const canSetInitialBalance = req.user.role === 'admin' || (Array.isArray(req.user.permissions) && req.user.permissions.includes('customers'));
  const startingBalance = canSetInitialBalance ? (Number(initial_balance !== undefined ? initial_balance : (balance || 0)) || 0) : 0;

  let serializedAdditional = '[]';
  if (Array.isArray(additional_phones)) {
    serializedAdditional = JSON.stringify(additional_phones.map(p => String(p).trim()).filter(Boolean));
  } else if (typeof additional_phones === 'string' && additional_phones.trim()) {
    try {
      serializedAdditional = additional_phones.trim().startsWith('[')
        ? additional_phones.trim()
        : JSON.stringify(additional_phones.split(',').map(p => p.trim()).filter(Boolean));
    } catch (e) {
      serializedAdditional = '[]';
    }
  }

  const parsedTargetCount = Math.max(0, parseInt(target_invoices_count, 10) || 0);
  const parsedTargetAmount = Math.max(0, parseFloat(target_invoices_amount) || 0);

  try {
    if (cleanBasket) {
      const baskets = await getLocationBasketsList();
      if (!baskets.includes(cleanBasket)) {
        baskets.push(cleanBasket);
        await saveLocationBasketsList(baskets);
      }
    }

    const cleanStatus = ['active', 'inactive'].includes(status) ? status : 'active';
    const cleanStatusNote = (status_note || '').trim();

    const result = await db.runAsync(
      `INSERT INTO customers (name, business_name, phone, additional_phones, address, latitude, longitude, notes, balance, target_invoices_count, target_invoices_amount, location_basket, status, status_note, status_updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        cleanName,
        cleanBusinessName,
        phone ? phone.trim() : '',
        serializedAdditional,
        address ? address.trim() : '',
        latitude ? Number(latitude) : null,
        longitude ? Number(longitude) : null,
        notes || '',
        startingBalance,
        parsedTargetCount,
        parsedTargetAmount,
        cleanBasket,
        cleanStatus,
        cleanStatusNote
      ]
    );

    const customerRaw = await db.getAsync(`
      SELECT c.*,
             (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) as invoices_count,
             (SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE customer_id = c.id) as total_invoices_amount,
             (SELECT GROUP_CONCAT(DISTINCT p.category)
              FROM invoices i
              JOIN invoice_items ii ON i.id = ii.invoice_id
              JOIN products p ON ii.product_id = p.id
              WHERE i.customer_id = c.id AND p.category IS NOT NULL AND p.category != '') as purchased_categories
      FROM customers c WHERE c.id = ?
    `, [result.lastID]);

    const customer = formatCustomerObj(customerRaw);
    res.status(201).json({ success: true, message: 'تم إضافة العميل بنجاح', customer });
  } catch (err) {
    console.error('Error inserting customer:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ العميل' });
  }
});

// PUT /api/customers/:id
router.put('/:id', verifyToken, requireCustomersManage, requireCustomerAction, async (req, res) => {
  const { 
    name, 
    business_name, 
    phone, 
    additional_phones,
    address, 
    latitude, 
    longitude, 
    notes, 
    balance,
    target_invoices_count,
    target_invoices_amount,
    location_basket,
    status,
    status_note
  } = req.body;
  const customerId = req.params.id;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: 'اسم المسؤول / العميل مطلوب' });
  }

  try {
    const cleanName = name.trim();
    const cleanBusinessName = business_name !== undefined ? (business_name ? business_name.trim() : '') : null;
    const cleanBasket = location_basket !== undefined ? (location_basket ? location_basket.trim() : '') : null;
    
    if (cleanBasket) {
      const baskets = await getLocationBasketsList();
      if (!baskets.includes(cleanBasket)) {
        baskets.push(cleanBasket);
        await saveLocationBasketsList(baskets);
      }
    }

    let serializedAdditional = undefined;
    if (additional_phones !== undefined) {
      if (Array.isArray(additional_phones)) {
        serializedAdditional = JSON.stringify(additional_phones.map(p => String(p).trim()).filter(Boolean));
      } else if (typeof additional_phones === 'string') {
        serializedAdditional = additional_phones.trim().startsWith('[')
          ? additional_phones.trim()
          : JSON.stringify(additional_phones.split(',').map(p => p.trim()).filter(Boolean));
      }
    }

    const parsedTargetCount = target_invoices_count !== undefined 
      ? Math.max(0, parseInt(target_invoices_count, 10) || 0) 
      : null;
    const parsedTargetAmount = target_invoices_amount !== undefined 
      ? Math.max(0, parseFloat(target_invoices_amount) || 0) 
      : null;

    if (balance !== undefined && balance !== null && balance !== '') {
      await db.runAsync(
        `UPDATE customers
         SET name = ?,
             business_name = COALESCE(?, business_name),
             phone = ?,
             additional_phones = COALESCE(?, additional_phones),
             address = ?,
             latitude = ?,
             longitude = ?,
             notes = ?,
             balance = ?,
             target_invoices_count = COALESCE(?, target_invoices_count),
             target_invoices_amount = COALESCE(?, target_invoices_amount),
             location_basket = COALESCE(?, location_basket)
         WHERE id = ?`,
        [
          cleanName,
          cleanBusinessName,
          phone ? phone.trim() : '',
          serializedAdditional,
          address ? address.trim() : '',
          latitude ? Number(latitude) : null,
          longitude ? Number(longitude) : null,
          notes || '',
          Number(balance) || 0,
          parsedTargetCount,
          parsedTargetAmount,
          cleanBasket,
          customerId
        ]
      );
    } else {
      await db.runAsync(
        `UPDATE customers
         SET name = ?,
             business_name = COALESCE(?, business_name),
             phone = ?,
             additional_phones = COALESCE(?, additional_phones),
             address = ?,
             latitude = ?,
             longitude = ?,
             notes = ?,
             target_invoices_count = COALESCE(?, target_invoices_count),
             target_invoices_amount = COALESCE(?, target_invoices_amount),
             location_basket = COALESCE(?, location_basket)
         WHERE id = ?`,
        [
          cleanName,
          cleanBusinessName,
          phone ? phone.trim() : '',
          serializedAdditional,
          address ? address.trim() : '',
          latitude ? Number(latitude) : null,
          longitude ? Number(longitude) : null,
          notes || '',
          parsedTargetCount,
          parsedTargetAmount,
          cleanBasket,
          customerId
        ]
      );
    }

    if (status && ['active', 'inactive'].includes(status)) {
      const existing = await db.getAsync('SELECT status FROM customers WHERE id = ?', [customerId]);
      const oldStatus = existing ? (existing.status || 'active') : 'active';
      const cleanReason = (status_note || '').trim();

      await db.runAsync(
        `UPDATE customers SET status = ?, status_note = ?, status_updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [status, cleanReason, customerId]
      );

      if (oldStatus !== status || cleanReason) {
        try {
          await db.runAsync(
            `INSERT INTO status_change_logs (entity_type, entity_id, old_status, new_status, reason, user_id, user_name)
             VALUES ('customer', ?, ?, ?, ?, ?, ?)`,
            [customerId, oldStatus, status, cleanReason, req.user?.id || null, req.user?.name || 'المدير العام']
          );
        } catch (logErr) {}
      }
    }

    const customerRaw = await db.getAsync(`
      SELECT c.*,
             (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) as invoices_count,
             (SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE customer_id = c.id) as total_invoices_amount,
             (SELECT GROUP_CONCAT(DISTINCT p.category)
              FROM invoices i
              JOIN invoice_items ii ON i.id = ii.invoice_id
              JOIN products p ON ii.product_id = p.id
              WHERE i.customer_id = c.id AND p.category IS NOT NULL AND p.category != '') as purchased_categories
      FROM customers c WHERE c.id = ?
    `, [customerId]);

    const customer = formatCustomerObj(customerRaw);
    res.json({ success: true, message: 'تم تحديث بيانات العميل بنجاح', customer });
  } catch (err) {
    console.error('Error updating customer:', err);
    res.status(500).json({ success: false, message: 'خطأ في تعديل العميل' });
  }
});

// PATCH /api/customers/:id/status - Update customer active/inactive status with note/reason
router.patch('/:id/status', verifyToken, requireCustomersManage, requireCustomerAction, async (req, res) => {
  const customerId = req.params.id;
  const { status, status_note, note } = req.body;
  const reason = (note !== undefined ? note : (status_note || '')).trim();

  if (!status || !['active', 'inactive'].includes(status)) {
    return res.status(400).json({ success: false, message: 'حالة غير صالحة، يجب أن تكون نشط أو غير نشط' });
  }

  try {
    const existing = await db.getAsync('SELECT * FROM customers WHERE id = ?', [customerId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'العميل غير موجود' });
    }

    const oldStatus = existing.status || 'active';

    await db.runAsync(
      `UPDATE customers 
       SET status = ?, status_note = ?, status_updated_at = CURRENT_TIMESTAMP 
       WHERE id = ?`,
      [status, reason, customerId]
    );

    // Record in status_change_logs
    try {
      await db.runAsync(
        `INSERT INTO status_change_logs (entity_type, entity_id, old_status, new_status, reason, user_id, user_name)
         VALUES ('customer', ?, ?, ?, ?, ?, ?)`,
        [customerId, oldStatus, status, reason, req.user?.id || null, req.user?.name || 'المدير العام']
      );
    } catch (logErr) {
      console.warn('Could not write status log:', logErr);
    }

    const customerRaw = await db.getAsync(`
      SELECT c.*,
             (SELECT COUNT(*) FROM invoices WHERE customer_id = c.id) as invoices_count,
             (SELECT COALESCE(SUM(total_amount), 0) FROM invoices WHERE customer_id = c.id) as total_invoices_amount,
             (SELECT GROUP_CONCAT(DISTINCT p.category)
              FROM invoices i
              JOIN invoice_items ii ON i.id = ii.invoice_id
              JOIN products p ON ii.product_id = p.id
              WHERE i.customer_id = c.id AND p.category IS NOT NULL AND p.category != '') as purchased_categories
      FROM customers c WHERE c.id = ?
    `, [customerId]);

    const customer = formatCustomerObj(customerRaw);
    res.json({
      success: true,
      message: status === 'active' ? 'تم تنشيط العميل بنجاح' : 'تم تحويل العميل إلى غير نشط بنجاح',
      customer
    });
  } catch (err) {
    console.error('Error changing customer status:', err);
    res.status(500).json({ success: false, message: 'خطأ في تحديث حالة العميل' });
  }
});

// DELETE /api/customers/:id (Admin only or action token)
router.delete('/:id', verifyToken, requireCustomersManage, requireCustomerAction, async (req, res) => {
  const customerId = req.params.id;
  try {
    const invoiceCount = await db.getAsync('SELECT COUNT(*) as count FROM invoices WHERE customer_id = ?', [customerId]);
    if (invoiceCount.count > 0) {
      return res.status(400).json({ success: false, message: 'لا يمكن حذف العميل لوجود فواتير مسجلة باسمه' });
    }

    await db.runAsync('DELETE FROM customers WHERE id = ?', [customerId]);
    res.json({ success: true, message: 'تم حذف العميل بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في حذف العميل' });
  }
});


// GET /api/customers/:id/ledger - Full customer account statement & credit balance
router.get('/:id/ledger', verifyToken, requireAdminOrPermission('customers', 'all-invoices', 'reports', 'sales'), async (req, res) => {
  try {
    const { id } = req.params;
    const { startDate, endDate } = req.query;

    const customer = await db.getAsync('SELECT * FROM customers WHERE id = ?', [id]);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'العميل غير موجود' });
    }

    // Parse customer phones
    try {
      if (customer.additional_phones && typeof customer.additional_phones === 'string') {
        customer.additional_phones = JSON.parse(customer.additional_phones);
      }
    } catch (e) {
      customer.additional_phones = [];
    }

    // Invoices
    const invoices = await db.allAsync(`
      SELECT inv.*, u.name as rep_name
      FROM invoices inv
      LEFT JOIN users u ON inv.rep_id = u.id
      WHERE inv.customer_id = ?
      ORDER BY inv.created_at ASC, inv.id ASC
    `, [id]);

    // Attach items to invoices if any
    if (invoices.length > 0) {
      const invIds = invoices.map(i => i.id);
      try {
        const items = await db.allAsync(`
          SELECT ii.*, p.name as product_name, p.code as product_code
          FROM invoice_items ii
          LEFT JOIN products p ON ii.product_id = p.id
          WHERE ii.invoice_id IN (${invIds.join(',')})
        `);
        const itemsByInv = {};
        for (const it of items) {
          if (!itemsByInv[it.invoice_id]) itemsByInv[it.invoice_id] = [];
          itemsByInv[it.invoice_id].push(it);
        }
        for (const inv of invoices) {
          inv.items = itemsByInv[inv.id] || [];
        }
      } catch (err) {
        console.error('Error fetching invoice items for ledger:', err);
      }
    }

    // Payments
    const payments = await db.allAsync(`
      SELECT cp.*, u.name as collected_by_name
      FROM customer_payments cp
      LEFT JOIN users u ON cp.collected_by_user_id = u.id
      WHERE cp.customer_id = ?
      ORDER BY cp.created_at ASC, cp.id ASC
    `, [id]);

    // Returns
    let returns = [];
    try {
      returns = await db.allAsync(`
        SELECT ret.*, u.name as rep_name
        FROM returns ret
        LEFT JOIN users u ON ret.created_by = u.id
        WHERE ret.customer_id = ?
        ORDER BY ret.created_at ASC, ret.id ASC
      `, [id]);
    } catch (e) {
      returns = [];
    }

    // Date filtering & running balance calculations
    const startFilterTime = startDate ? new Date(startDate + 'T00:00:00.000Z').getTime() : null;
    const endFilterTime = endDate ? new Date(endDate + 'T23:59:59.999Z').getTime() : null;

    let opening_balance = 0;
    const periodTransactions = [];

    // Process all invoices
    for (const inv of invoices) {
      const invTime = new Date(inv.created_at).getTime();
      const debit = Number(inv.total_amount) || 0;
      const credit = Number(inv.paid_amount) || 0;
      const net = debit - credit;

      if (startFilterTime && invTime < startFilterTime) {
        opening_balance += net;
      } else if (!endFilterTime || invTime <= endFilterTime) {
        periodTransactions.push({
          id: `inv_${inv.id}`,
          raw_id: inv.id,
          type: 'invoice',
          ref: inv.invoice_number,
          date: inv.created_at,
          title: `فاتورة مبيعات (${inv.invoice_number})`,
          notes: inv.notes || '',
          user_name: inv.rep_name || 'الإدارة',
          payment_method: inv.payment_method || 'cash',
          payment_status: inv.payment_status || 'paid',
          debit,
          credit,
          net,
          items: inv.items || []
        });
      }
    }

    // Process all payments
    for (const cp of payments) {
      const cpTime = new Date(cp.created_at).getTime();
      const credit = Number(cp.amount) || 0;
      const net = -credit;

      if (startFilterTime && cpTime < startFilterTime) {
        opening_balance += net;
      } else if (!endFilterTime || cpTime <= endFilterTime) {
        const methodLabel = cp.payment_method === 'cash' ? 'نقداً' : (cp.payment_method === 'wallet' ? 'محفظة' : (cp.payment_method === 'bank' ? 'تحويل بنكي' : 'شيك'));
        periodTransactions.push({
          id: `pay_${cp.id}`,
          raw_id: cp.id,
          type: 'payment',
          ref: `REC-${cp.id}`,
          date: cp.created_at,
          title: `سند تحصيل نقدية (${methodLabel})`,
          notes: cp.notes || '',
          user_name: cp.collected_by_name || 'الإدارة',
          payment_method: cp.payment_method || 'cash',
          debit: 0,
          credit,
          net,
          invoice_id: cp.invoice_id
        });
      }
    }

    // Process all returns
    for (const ret of returns) {
      const retTime = new Date(ret.created_at).getTime();
      const credit = Number(ret.total_refund_amount) || 0;
      const net = -credit;

      if (startFilterTime && retTime < startFilterTime) {
        opening_balance += net;
      } else if (!endFilterTime || retTime <= endFilterTime) {
        periodTransactions.push({
          id: `ret_${ret.id}`,
          raw_id: ret.id,
          type: 'return',
          ref: ret.return_number || `RET-${ret.id}`,
          date: ret.created_at,
          title: `مرتجع مبيعات (${ret.return_number || `RET-${ret.id}`})`,
          notes: ret.notes || '',
          user_name: ret.rep_name || 'الإدارة',
          refund_method: ret.refund_method || 'cash',
          debit: 0,
          credit,
          net
        });
      }
    }

    // Sort period transactions chronologically
    periodTransactions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // Calculate running balance
    let running = opening_balance;
    let total_debit = 0;
    let total_credit = 0;

    for (const tx of periodTransactions) {
      running += tx.net;
      tx.running_balance = running;
      total_debit += tx.debit;
      total_credit += tx.credit;
    }

    res.json({
      success: true,
      customer,
      dateRange: {
        startDate: startDate || null,
        endDate: endDate || null
      },
      opening_balance,
      transactions: periodTransactions,
      summary: {
        opening_balance,
        total_debit,
        total_credit,
        net_period_change: total_debit - total_credit,
        closing_balance: running,
        current_debt: Number(customer.balance) || 0
      },
      raw: {
        invoices,
        payments,
        returns
      }
    });
  } catch (error) {
    console.error('Error fetching customer ledger:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب كشف حساب العميل' });
  }
});

// POST /api/customers/:id/payments - Record customer payment collection
router.post('/:id/payments', verifyToken, requireAdminOrPermission('customers', 'sales', 'all-invoices'), async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, payment_method = 'cash', invoice_id, notes } = req.body;

    const payAmount = Number(amount);
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال مبلغ صحيح' });
    }

    const newBalance = await db.runInTransaction(async (tx) => {
      const customer = await tx.getAsync('SELECT * FROM customers WHERE id = ?', [id]);
      if (!customer) {
        const err = new Error('العميل غير موجود');
        err.status = 404;
        throw err;
      }

      let inv = null;
      if (invoice_id) {
        inv = await tx.getAsync('SELECT * FROM invoices WHERE id = ? AND customer_id = ?', [invoice_id, id]);
        if (!inv) {
          const err = new Error('الفاتورة غير موجودة أو لا تخص هذا العميل');
          err.status = 400;
          throw err;
        }
        const currRemaining = Number(inv.remaining_amount || 0);
        if (currRemaining <= 0) {
          const err = new Error('هذه الفاتورة مسددة بالكامل بالفعل');
          err.status = 400;
          throw err;
        }
        if (payAmount > currRemaining + 0.01) {
          const err = new Error(`المبلغ المُحصَّل (${payAmount}) أكبر من المتبقي على هذه الفاتورة (${currRemaining}). سجّل الفرق كدفعة عامة على حساب العميل بدلاً من ربطها بالفاتورة.`);
          err.status = 400;
          throw err;
        }
      }

      await tx.runAsync(`
        INSERT INTO customer_payments (customer_id, invoice_id, amount, payment_method, notes, collected_by_user_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `, [id, invoice_id || null, payAmount, payment_method, notes || '', req.user.id]);

      // Only the amount actually applied to a debt may reduce the customer balance;
      // deducting the raw payment would silently write off other open invoices.
      const appliedAmount = inv
        ? Math.min(payAmount, Math.max(0, Number(inv.remaining_amount || 0)))
        : payAmount;

      // Atomically deduct from customer balance inside transaction
      await tx.runAsync('UPDATE customers SET balance = MAX(0, COALESCE(balance, 0) - ?) WHERE id = ?', [appliedAmount, id]);
      const updatedCustomer = await tx.getAsync('SELECT balance FROM customers WHERE id = ?', [id]);

      if (inv) {
        const applied = appliedAmount;
        const invRemaining = Math.max(0, Number(inv.remaining_amount || 0) - applied);
        const invPaid = Number(inv.paid_amount || 0) + applied;
        const invStatus = invRemaining === 0 ? 'paid' : 'partial';
        await tx.runAsync(
          'UPDATE invoices SET paid_amount = ?, remaining_amount = ?, payment_status = ? WHERE id = ?',
          [invPaid, invRemaining, invStatus, invoice_id]
        );
      }

      return Number(updatedCustomer?.balance || 0);
    });

    // The invoice inflow must shrink by the amount collected here, otherwise the same cash
    // would be counted both as a sale inflow and as a customer_payment inflow.
    if (invoice_id) {
      try {
        await reconcileInvoiceDrawerFlow(Number(invoice_id));
      } catch (e) {
        console.error('Drawer reconcile after payment failed:', e);
      }
    }

    res.json({
      success: true,
      message: 'تم تسجيل سند التحصيل وتخفيض مديونية العميل بنجاح',
      new_balance: newBalance
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Error recording customer payment:', error);
    res.status(500).json({ success: false, message: 'فشل في تسجيل سند التحصيل' });
  }
});


// -------------------------------------------------------------
// Customer Locations Sub-Routes
// -------------------------------------------------------------

// GET /api/customers/:id/locations - List all branches/locations for customer
router.get('/:id/locations', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const locations = await db.allAsync(
      'SELECT * FROM customer_locations WHERE customer_id = ? ORDER BY is_default DESC, id ASC',
      [id]
    );

    // If no locations exist yet, return customer address as default
    if (locations.length === 0) {
      const customer = await db.getAsync('SELECT address, phone, latitude, longitude FROM customers WHERE id = ?', [id]);
      if (customer) {
        locations.push({
          id: null,
          customer_id: Number(id),
          name: 'المقر الرئيسي',
          address: customer.address || '',
          phone: customer.phone || '',
          latitude: customer.latitude || null,
          longitude: customer.longitude || null,
          is_default: 1
        });
      }
    }

    res.json({ success: true, locations });
  } catch (error) {
    console.error('Error fetching customer locations:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب فروع ومواقع العميل' });
  }
});

// POST /api/customers/:id/locations - Add a new branch/location
router.post('/:id/locations', verifyToken, requireCustomersManage, async (req, res) => {
  try {
    const customerId = Number(req.params.id);
    const { name, address, phone, latitude, longitude, is_default, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال اسم الموقع / الفرع' });
    }

    const customer = await db.getAsync('SELECT * FROM customers WHERE id = ?', [customerId]);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'العميل غير موجود' });
    }

    // Check if this is the first location or marked as default
    const existingCount = await db.getAsync('SELECT COUNT(*) as cnt FROM customer_locations WHERE customer_id = ?', [customerId]);
    const setAsDefault = is_default || existingCount.cnt === 0 ? 1 : 0;

    if (setAsDefault) {
      await db.runAsync('UPDATE customer_locations SET is_default = 0 WHERE customer_id = ?', [customerId]);
    }

    const result = await db.runAsync(
      `INSERT INTO customer_locations (customer_id, name, address, phone, latitude, longitude, is_default, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customerId,
        name.trim(),
        address ? address.trim() : '',
        phone ? phone.trim() : '',
        latitude ? Number(latitude) : null,
        longitude ? Number(longitude) : null,
        setAsDefault,
        notes || ''
      ]
    );

    const newLoc = await db.getAsync('SELECT * FROM customer_locations WHERE id = ?', [result.lastID]);
    res.status(201).json({ success: true, location: newLoc, message: 'تمت إضافة موقع الفرع بنجاح' });
  } catch (error) {
    console.error('Error adding customer location:', error);
    res.status(500).json({ success: false, message: 'فشل في إضافة موقع الفرع' });
  }
});

// PUT /api/customers/:id/locations/:locId - Update a branch/location
router.put('/:id/locations/:locId', verifyToken, requireCustomersManage, async (req, res) => {
  try {
    const customerId = Number(req.params.id);
    const locId = Number(req.params.locId);
    const { name, address, phone, latitude, longitude, is_default, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال اسم الموقع / الفرع' });
    }

    if (is_default) {
      await db.runAsync('UPDATE customer_locations SET is_default = 0 WHERE customer_id = ?', [customerId]);
    }

    await db.runAsync(
      `UPDATE customer_locations
       SET name = ?, address = ?, phone = ?, latitude = ?, longitude = ?, is_default = COALESCE(?, is_default), notes = ?
       WHERE id = ? AND customer_id = ?`,
      [
        name.trim(),
        address ? address.trim() : '',
        phone ? phone.trim() : '',
        latitude !== undefined ? Number(latitude) : null,
        longitude !== undefined ? Number(longitude) : null,
        is_default !== undefined ? (is_default ? 1 : 0) : null,
        notes || '',
        locId,
        customerId
      ]
    );

    const updated = await db.getAsync('SELECT * FROM customer_locations WHERE id = ?', [locId]);
    res.json({ success: true, location: updated, message: 'تم تحديث الموقع بنجاح' });
  } catch (error) {
    console.error('Error updating customer location:', error);
    res.status(500).json({ success: false, message: 'فشل في تحديث الموقع' });
  }
});

// DELETE /api/customers/:id/locations/:locId - Delete location
router.delete('/:id/locations/:locId', verifyToken, requireCustomersManage, async (req, res) => {
  try {
    const customerId = Number(req.params.id);
    const locId = Number(req.params.locId);

    const loc = await db.getAsync('SELECT * FROM customer_locations WHERE id = ? AND customer_id = ?', [locId, customerId]);
    if (!loc) {
      return res.status(404).json({ success: false, message: 'الموقع غير موجود' });
    }

    // Check if this location was used in invoices
    const usedCount = await db.getAsync('SELECT COUNT(*) as cnt FROM invoices WHERE customer_location_id = ?', [locId]);
    if (usedCount && usedCount.cnt > 0) {
      return res.status(400).json({
        success: false,
        message: `لا يمكن حذف هذا الموقع لأنه مرتبط بـ ${usedCount.cnt} فاتورة مبيعات سابقة. يمكنك تعديل بياناته بدلاً من حذفه.`
      });
    }

    await db.runAsync('DELETE FROM customer_locations WHERE id = ?', [locId]);

    // If deleted location was default, make another one default
    if (loc.is_default) {
      const another = await db.getAsync('SELECT id FROM customer_locations WHERE customer_id = ? LIMIT 1', [customerId]);
      if (another) {
        await db.runAsync('UPDATE customer_locations SET is_default = 1 WHERE id = ?', [another.id]);
      }
    }

    res.json({ success: true, message: 'تم حذف الموقع بنجاح' });
  } catch (error) {
    console.error('Error deleting customer location:', error);
    res.status(500).json({ success: false, message: 'فشل في حذف الموقع' });
  }
});

module.exports = router;


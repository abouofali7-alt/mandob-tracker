const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrActionToken } = require('../middleware/auth');

// GET /api/suppliers - List all suppliers with balance summary & locations
router.get('/', verifyToken, async (req, res) => {
  try {
    const suppliers = await db.allAsync(`
      SELECT s.*,
        COALESCE(s.status, 'active') as status,
        COALESCE(s.status_note, '') as status_note,
        s.status_updated_at,
        COALESCE((SELECT COUNT(*) FROM purchases WHERE supplier_id = s.id), 0) as total_purchases_count,
        COALESCE((SELECT SUM(total_amount) FROM purchases WHERE supplier_id = s.id), 0) as total_purchases_amount,
        COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_id = s.id), 0) as total_paid_amount
      FROM suppliers s
      ORDER BY s.id DESC
    `);

    const allLocations = await db.allAsync('SELECT * FROM supplier_locations ORDER BY is_default DESC, id ASC');
    const locMap = {};
    for (const loc of allLocations) {
      if (!locMap[loc.supplier_id]) locMap[loc.supplier_id] = [];
      locMap[loc.supplier_id].push(loc);
    }

    for (const s of suppliers) {
      s.locations = locMap[s.id] || [];
      if (s.locations.length === 0) {
        s.locations = [{
          id: null,
          supplier_id: s.id,
          name: 'المقر الرئيسي / المستودع',
          address: s.address || '',
          phone: s.phone || '',
          is_default: 1
        }];
      }
    }

    res.json({ success: true, suppliers });
  } catch (error) {
    console.error('Error fetching suppliers:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ أثناء جلب الموردين' });
  }
});

// POST /api/suppliers - Add new supplier
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { name, company_name, phone, phone2, address, notes, initial_balance, status = 'active', status_note = '' } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'اسم المورد مطلوب' });
    }

    const balance = Number(initial_balance) || 0;
    const cleanStatus = ['active', 'inactive'].includes(status) ? status : 'active';
    const cleanStatusNote = (status_note || '').trim();

    const result = await db.runAsync(`
      INSERT INTO suppliers (name, company_name, phone, phone2, address, balance, notes, status, status_note, status_updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `, [name.trim(), company_name || '', phone || '', phone2 || '', address || '', balance, notes || '', cleanStatus, cleanStatusNote]);

    const newSupplier = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [result.lastID]);
    try {
      await db.runAsync(
        `INSERT INTO supplier_locations (supplier_id, name, address, phone, is_default, notes)
         VALUES (?, ?, ?, ?, 1, ?)`,
        [result.lastID, 'المقر الرئيسي / المستودع', address || '', phone || '', 'الموقع الافتراضي المنشأ تلقائياً']
      );
      newSupplier.locations = await db.allAsync('SELECT * FROM supplier_locations WHERE supplier_id = ?', [result.lastID]);
    } catch (e) {
      console.error('Error seeding default supplier location:', e);
    }
    res.json({ success: true, supplier: newSupplier, message: 'تمت إضافة المورد بنجاح' });
  } catch (error) {
    console.error('Error adding supplier:', error);
    res.status(500).json({ success: false, message: 'فشل في إضافة المورد' });
  }
});

// PUT /api/suppliers/:id - Update supplier
router.put('/:id', verifyToken, requireAdminOrActionToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, company_name, phone, phone2, address, notes, balance, initial_balance, status, status_note } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'اسم المورد مطلوب' });
    }

    const existing = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'المورد غير موجود' });
    }

    const balToUpdate = balance !== undefined ? balance : initial_balance;

    if (balToUpdate !== undefined && balToUpdate !== null && balToUpdate !== '') {
      await db.runAsync(`
        UPDATE suppliers
        SET name = ?, company_name = ?, phone = ?, phone2 = ?, address = ?, notes = ?, balance = ?
        WHERE id = ?
      `, [name.trim(), company_name || '', phone || '', phone2 || '', address || '', notes || '', Number(balToUpdate) || 0, id]);
    } else {
      await db.runAsync(`
        UPDATE suppliers
        SET name = ?, company_name = ?, phone = ?, phone2 = ?, address = ?, notes = ?
        WHERE id = ?
      `, [name.trim(), company_name || '', phone || '', phone2 || '', address || '', notes || '', id]);
    }

    if (status && ['active', 'inactive'].includes(status)) {
      const oldStatus = existing.status || 'active';
      const cleanReason = (status_note || '').trim();
      await db.runAsync(
        `UPDATE suppliers SET status = ?, status_note = ?, status_updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [status, cleanReason, id]
      );

      if (oldStatus !== status || cleanReason) {
        try {
          await db.runAsync(
            `INSERT INTO status_change_logs (entity_type, entity_id, old_status, new_status, reason, user_id, user_name)
             VALUES ('supplier', ?, ?, ?, ?, ?, ?)`,
            [id, oldStatus, status, cleanReason, req.user?.id || null, req.user?.name || 'المدير العام']
          );
        } catch (logErr) {}
      }
    }

    const updated = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [id]);
    res.json({ success: true, supplier: updated, message: 'تم تحديث بيانات المورد' });
  } catch (error) {
    console.error('Error updating supplier:', error);
    res.status(500).json({ success: false, message: 'فشل في تحديث بيانات المورد' });
  }
});

// PATCH /api/suppliers/:id/status - Update supplier active/inactive status with reason
router.patch('/:id/status', verifyToken, requireAdminOrActionToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, status_note, note } = req.body;
    const reason = (note !== undefined ? note : (status_note || '')).trim();

    if (!status || !['active', 'inactive'].includes(status)) {
      return res.status(400).json({ success: false, message: 'حالة غير صالحة، يجب أن تكون نشط أو غير نشط' });
    }

    const existing = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'المورد غير موجود' });
    }

    const oldStatus = existing.status || 'active';

    await db.runAsync(
      `UPDATE suppliers
       SET status = ?, status_note = ?, status_updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [status, reason, id]
    );

    try {
      await db.runAsync(
        `INSERT INTO status_change_logs (entity_type, entity_id, old_status, new_status, reason, user_id, user_name)
         VALUES ('supplier', ?, ?, ?, ?, ?, ?)`,
        [id, oldStatus, status, reason, req.user?.id || null, req.user?.name || 'المدير العام']
      );
    } catch (logErr) {
      console.warn('Could not write status log:', logErr);
    }

    const updated = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [id]);
    res.json({
      success: true,
      message: status === 'active' ? 'تم تنشيط المورد بنجاح' : 'تم تحويل المورد إلى غير نشط بنجاح',
      supplier: updated
    });
  } catch (error) {
    console.error('Error changing supplier status:', error);
    res.status(500).json({ success: false, message: 'خطأ في تحديث حالة المورد' });
  }
});

// DELETE /api/suppliers/:id - Delete supplier
router.delete('/:id', verifyToken, requireAdminOrActionToken, async (req, res) => {
  try {
    const { id } = req.params;
    const purchasesCount = await db.getAsync('SELECT COUNT(*) as count FROM purchases WHERE supplier_id = ?', [id]);
    if (purchasesCount && purchasesCount.count > 0) {
      return res.status(400).json({ success: false, message: 'لا يمكن حذف المورد لوجود فواتير مشتريات مرتبطة به' });
    }

    await db.runAsync('DELETE FROM suppliers WHERE id = ?', [id]);
    res.json({ success: true, message: 'تم حذف المورد بنجاح' });
  } catch (error) {
    console.error('Error deleting supplier:', error);
    res.status(500).json({ success: false, message: 'فشل في حذف المورد' });
  }
});

// GET /api/suppliers/:id/ledger - Full supplier account statement
router.get('/:id/ledger', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const supplier = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [id]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'المورد غير موجود' });
    }

    // Purchases
    const purchases = await db.allAsync(`
      SELECT p.*,
        (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = p.id) as items_count
      FROM purchases p
      WHERE p.supplier_id = ?
      ORDER BY p.id DESC
    `, [id]);

    // Payments
    const payments = await db.allAsync(`
      SELECT * FROM supplier_payments
      WHERE supplier_id = ?
      ORDER BY id DESC
    `, [id]);

    res.json({
      success: true,
      supplier,
      purchases,
      payments
    });
  } catch (error) {
    console.error('Error fetching supplier ledger:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب كشف حساب المورد' });
  }
});

// POST /api/suppliers/:id/payments - Record a payment voucher to supplier
router.post('/:id/payments', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, payment_method, purchase_id, notes } = req.body;

    const payAmount = Number(amount);
    if (!payAmount || payAmount <= 0) {
      return res.status(400).json({ success: false, message: 'يجب إدخال مبلغ صحيح' });
    }

    const supplier = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [id]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'المورد غير موجود' });
    }

    // Insert payment
    await db.runAsync(`
      INSERT INTO supplier_payments (supplier_id, purchase_id, amount, payment_method, notes)
      VALUES (?, ?, ?, ?, ?)
    `, [id, purchase_id || null, payAmount, payment_method || 'cash', notes || '']);

    // Deduct from supplier balance
    const newBalance = Math.max(0, (supplier.balance || 0) - payAmount);
    await db.runAsync('UPDATE suppliers SET balance = ? WHERE id = ?', [newBalance, id]);

    // If payment was for a specific purchase, update remaining on that purchase
    if (purchase_id) {
      const pur = await db.getAsync('SELECT * FROM purchases WHERE id = ?', [purchase_id]);
      if (pur) {
        const purRemaining = Math.max(0, pur.remaining_amount - payAmount);
        const purPaid = pur.paid_amount + payAmount;
        const purStatus = purRemaining === 0 ? 'paid' : 'partial';
        await db.runAsync(
          'UPDATE purchases SET paid_amount = ?, remaining_amount = ?, payment_status = ? WHERE id = ?',
          [purPaid, purRemaining, purStatus, purchase_id]
        );
      }
    }

    res.json({
      success: true,
      message: 'تم تسجيل سند صرف الدفعة وتحديث رصيد المورد بنجاح',
      new_balance: newBalance
    });
  } catch (error) {
    console.error('Error recording supplier payment:', error);
    res.status(500).json({ success: false, message: 'فشل في تسجيل سند الصرف' });
  }
});


// -------------------------------------------------------------
// Supplier Locations Sub-Routes
// -------------------------------------------------------------

// GET /api/suppliers/:id/locations - List all locations/warehouses for supplier
router.get('/:id/locations', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const locations = await db.allAsync(
      'SELECT * FROM supplier_locations WHERE supplier_id = ? ORDER BY is_default DESC, id ASC',
      [id]
    );

    if (locations.length === 0) {
      const supplier = await db.getAsync('SELECT address, phone FROM suppliers WHERE id = ?', [id]);
      if (supplier) {
        locations.push({
          id: null,
          supplier_id: Number(id),
          name: 'المقر الرئيسي / المستودع',
          address: supplier.address || '',
          phone: supplier.phone || '',
          is_default: 1
        });
      }
    }

    res.json({ success: true, locations });
  } catch (error) {
    console.error('Error fetching supplier locations:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب مواقع المورد' });
  }
});

// POST /api/suppliers/:id/locations - Add a new location/warehouse
router.post('/:id/locations', verifyToken, async (req, res) => {
  try {
    const supplierId = Number(req.params.id);
    const { name, address, phone, latitude, longitude, is_default, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال اسم موقع أو مستودع المورد' });
    }

    const supplier = await db.getAsync('SELECT * FROM suppliers WHERE id = ?', [supplierId]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'المورد غير موجود' });
    }

    const existingCount = await db.getAsync('SELECT COUNT(*) as cnt FROM supplier_locations WHERE supplier_id = ?', [supplierId]);
    const setAsDefault = is_default || existingCount.cnt === 0 ? 1 : 0;

    if (setAsDefault) {
      await db.runAsync('UPDATE supplier_locations SET is_default = 0 WHERE supplier_id = ?', [supplierId]);
    }

    const result = await db.runAsync(
      `INSERT INTO supplier_locations (supplier_id, name, address, phone, latitude, longitude, is_default, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        supplierId,
        name.trim(),
        address ? address.trim() : '',
        phone ? phone.trim() : '',
        latitude ? Number(latitude) : null,
        longitude ? Number(longitude) : null,
        setAsDefault,
        notes || ''
      ]
    );

    const newLoc = await db.getAsync('SELECT * FROM supplier_locations WHERE id = ?', [result.lastID]);
    res.status(201).json({ success: true, location: newLoc, message: 'تمت إضافة موقع المورد بنجاح' });
  } catch (error) {
    console.error('Error adding supplier location:', error);
    res.status(500).json({ success: false, message: 'فشل في إضافة موقع المورد' });
  }
});

// PUT /api/suppliers/:id/locations/:locId - Update location
router.put('/:id/locations/:locId', verifyToken, async (req, res) => {
  try {
    const supplierId = Number(req.params.id);
    const locId = Number(req.params.locId);
    const { name, address, phone, latitude, longitude, is_default, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال اسم موقع المورد' });
    }

    if (is_default) {
      await db.runAsync('UPDATE supplier_locations SET is_default = 0 WHERE supplier_id = ?', [supplierId]);
    }

    await db.runAsync(
      `UPDATE supplier_locations
       SET name = ?, address = ?, phone = ?, latitude = ?, longitude = ?, is_default = COALESCE(?, is_default), notes = ?
       WHERE id = ? AND supplier_id = ?`,
      [
        name.trim(),
        address ? address.trim() : '',
        phone ? phone.trim() : '',
        latitude !== undefined ? Number(latitude) : null,
        longitude !== undefined ? Number(longitude) : null,
        is_default !== undefined ? (is_default ? 1 : 0) : null,
        notes || '',
        locId,
        supplierId
      ]
    );

    const updated = await db.getAsync('SELECT * FROM supplier_locations WHERE id = ?', [locId]);
    res.json({ success: true, location: updated, message: 'تم تحديث موقع المورد بنجاح' });
  } catch (error) {
    console.error('Error updating supplier location:', error);
    res.status(500).json({ success: false, message: 'فشل في تحديث موقع المورد' });
  }
});

// DELETE /api/suppliers/:id/locations/:locId - Delete location
router.delete('/:id/locations/:locId', verifyToken, async (req, res) => {
  try {
    const supplierId = Number(req.params.id);
    const locId = Number(req.params.locId);

    const loc = await db.getAsync('SELECT * FROM supplier_locations WHERE id = ? AND supplier_id = ?', [locId, supplierId]);
    if (!loc) {
      return res.status(404).json({ success: false, message: 'الموقع غير موجود' });
    }

    // Check if location was used in purchases
    const usedCount = await db.getAsync('SELECT COUNT(*) as cnt FROM purchases WHERE supplier_location_id = ?', [locId]);
    if (usedCount && usedCount.cnt > 0) {
      return res.status(400).json({
        success: false,
        message: `لا يمكن حذف هذا الموقع لأنه مرتبط بـ ${usedCount.cnt} فاتورة مشتريات سابقة.`
      });
    }

    await db.runAsync('DELETE FROM supplier_locations WHERE id = ?', [locId]);

    if (loc.is_default) {
      const another = await db.getAsync('SELECT id FROM supplier_locations WHERE supplier_id = ? LIMIT 1', [supplierId]);
      if (another) {
        await db.runAsync('UPDATE supplier_locations SET is_default = 1 WHERE id = ?', [another.id]);
      }
    }

    res.json({ success: true, message: 'تم حذف موقع المورد بنجاح' });
  } catch (error) {
    console.error('Error deleting supplier location:', error);
    res.status(500).json({ success: false, message: 'فشل في حذف موقع المورد' });
  }
});

module.exports = router;


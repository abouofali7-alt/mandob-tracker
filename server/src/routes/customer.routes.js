const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET /api/customers (Admin & Rep)
router.get('/', verifyToken, async (req, res) => {
  try {
    const customers = await db.allAsync('SELECT * FROM customers ORDER BY name ASC');
    res.json({ success: true, customers });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات العملاء' });
  }
});

// POST /api/customers
router.post('/', verifyToken, async (req, res) => {
  const { name, business_name, phone, address, latitude, longitude, notes } = req.body;

  if (!name || !business_name) {
    return res.status(400).json({ success: false, message: 'اسم المسؤول واسم المكان مطلوبان' });
  }

  try {
    const result = await db.runAsync(
      `INSERT INTO customers (name, business_name, phone, address, latitude, longitude, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        name.trim(),
        business_name.trim(),
        phone ? phone.trim() : '',
        address ? address.trim() : '',
        latitude ? Number(latitude) : null,
        longitude ? Number(longitude) : null,
        notes || ''
      ]
    );

    const customer = await db.getAsync('SELECT * FROM customers WHERE id = ?', [result.lastID]);
    res.status(201).json({ success: true, message: 'تم إضافة العميل بنجاح', customer });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في حفظ العميل' });
  }
});

// PUT /api/customers/:id
router.put('/:id', verifyToken, async (req, res) => {
  const { name, business_name, phone, address, latitude, longitude, notes } = req.body;
  const customerId = req.params.id;

  try {
    await db.runAsync(
      `UPDATE customers
       SET name = ?, business_name = ?, phone = ?, address = ?, latitude = ?, longitude = ?, notes = ?
       WHERE id = ?`,
      [
        name.trim(),
        business_name.trim(),
        phone ? phone.trim() : '',
        address ? address.trim() : '',
        latitude ? Number(latitude) : null,
        longitude ? Number(longitude) : null,
        notes || '',
        customerId
      ]
    );

    const customer = await db.getAsync('SELECT * FROM customers WHERE id = ?', [customerId]);
    res.json({ success: true, message: 'تم تحديث بيانات العميل بنجاح', customer });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تعديل العميل' });
  }
});

// DELETE /api/customers/:id (Admin only)
router.delete('/:id', verifyToken, requireAdmin, async (req, res) => {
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

module.exports = router;

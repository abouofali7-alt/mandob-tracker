const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET /api/products (available for admin & rep)
router.get('/', verifyToken, async (req, res) => {
  try {
    const products = await db.allAsync('SELECT * FROM products ORDER BY name ASC');
    res.json({ success: true, products });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب قائمة المنتجات' });
  }
});

// POST /api/products (Admin only)
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  const { code, name, category, unit, unit_price, stock_quantity } = req.body;

  if (!code || !name || unit_price === undefined) {
    return res.status(400).json({ success: false, message: 'كود المنتج والاسم وسعر البيع حقول مطلوبة' });
  }

  try {
    const existing = await db.getAsync('SELECT id FROM products WHERE code = ?', [code.trim()]);
    if (existing) {
      return res.status(400).json({ success: false, message: 'كود المنتج مسجل مسبقاً' });
    }

    const result = await db.runAsync(
      `INSERT INTO products (code, name, category, unit, unit_price, stock_quantity)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [code.trim(), name.trim(), category || '', unit || 'قطعة', Number(unit_price), Number(stock_quantity || 0)]
    );

    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [result.lastID]);
    res.status(201).json({ success: true, message: 'تم إضافة المنتج بنجاح', product });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في إضافة المنتج' });
  }
});

// PUT /api/products/:id (Admin only)
router.put('/:id', verifyToken, requireAdmin, async (req, res) => {
  const { code, name, category, unit, unit_price, stock_quantity } = req.body;
  const productId = req.params.id;

  try {
    await db.runAsync(
      `UPDATE products 
       SET code = ?, name = ?, category = ?, unit = ?, unit_price = ?, stock_quantity = ?
       WHERE id = ?`,
      [code.trim(), name.trim(), category || '', unit || 'قطعة', Number(unit_price), Number(stock_quantity), productId]
    );

    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    res.json({ success: true, message: 'تم تعديل المنتج بنجاح', product });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تعديل المنتج' });
  }
});

// DELETE /api/products/:id (Admin only)
router.delete('/:id', verifyToken, requireAdmin, async (req, res) => {
  const productId = req.params.id;
  try {
    // Check if product is linked to invoices or trips
    const invoiceCount = await db.getAsync('SELECT COUNT(*) as count FROM invoice_items WHERE product_id = ?', [productId]);
    if (invoiceCount.count > 0) {
      return res.status(400).json({ success: false, message: 'لا يمكن حذف المنتج لأنه مرتبط بفواتير سابقة' });
    }

    await db.runAsync('DELETE FROM products WHERE id = ?', [productId]);
    res.json({ success: true, message: 'تم حذف المنتج بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في حذف المنتج' });
  }
});

// POST /api/products/:id/adjust-stock (Admin only)
router.post('/:id/adjust-stock', verifyToken, requireAdmin, async (req, res) => {
  const { adjustment, reason } = req.body; // adjustment can be positive or negative
  const productId = req.params.id;

  try {
    const product = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);
    if (!product) {
      return res.status(404).json({ success: false, message: 'المنتج غير موجود' });
    }

    const newStock = product.stock_quantity + Number(adjustment);
    if (newStock < 0) {
      return res.status(400).json({ success: false, message: 'الكمية المطلوبة تتجاوز الرصيد المتاح' });
    }

    await db.runAsync('UPDATE products SET stock_quantity = ? WHERE id = ?', [newStock, productId]);
    const updated = await db.getAsync('SELECT * FROM products WHERE id = ?', [productId]);

    res.json({ success: true, message: 'تم تعديل رصيد المخزن بنجاح', product: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تعديل الرصيد' });
  }
});

module.exports = router;

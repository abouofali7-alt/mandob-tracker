const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrActionToken } = require('../middleware/auth');

// GET /api/categories (List all categories & departments)
router.get('/', verifyToken, async (req, res) => {
  try {
    const categories = await db.allAsync(`
      SELECT c.*, p.name as parent_name,
             (SELECT COUNT(*) FROM products WHERE category = c.name OR department = c.name OR subcategory = c.name) as products_count
      FROM categories c
      LEFT JOIN categories p ON c.parent_id = p.id
      ORDER BY CASE WHEN c.type = 'department' THEN 0 ELSE 1 END, c.parent_id ASC, c.name ASC
    `);

    res.json({ success: true, categories });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب الأقسام والفئات' });
  }
});

// POST /api/categories (Admin creates new category or department)
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  const { name, parent_id = null, type = 'category', description = '' } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: 'اسم القسم أو الفئة مطلوب' });
  }

  try {
    const existing = await db.getAsync('SELECT id FROM categories WHERE name = ?', [name.trim()]);
    if (existing) {
      return res.status(400).json({ success: false, message: 'هذا الاسم مسجل مسبقاً' });
    }

    const result = await db.runAsync(
      `INSERT INTO categories (name, parent_id, type, description)
       VALUES (?, ?, ?, ?)`,
      [name.trim(), parent_id ? Number(parent_id) : null, type, description.trim()]
    );

    const category = await db.getAsync('SELECT * FROM categories WHERE id = ?', [result.lastID]);
    res.status(201).json({ success: true, message: 'تم إضافة القسم/الفئة بنجاح', category });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في إضافة الفئة' });
  }
});

// PUT /api/categories/:id (Admin updates category)
router.put('/:id', verifyToken, requireAdminOrActionToken, async (req, res) => {
  const { name, parent_id = null, type = 'category', description = '' } = req.body;
  const catId = req.params.id;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: 'الاسم مطلوب' });
  }

  try {
    await db.runAsync(
      `UPDATE categories 
       SET name = ?, parent_id = ?, type = ?, description = ?
       WHERE id = ?`,
      [name.trim(), parent_id ? Number(parent_id) : null, type, description.trim(), catId]
    );

    const category = await db.getAsync('SELECT * FROM categories WHERE id = ?', [catId]);
    res.json({ success: true, message: 'تم تعديل القسم/الفئة بنجاح', category });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في تعديل الفئة' });
  }
});

// DELETE /api/categories/:id (Admin deletes category)
router.delete('/:id', verifyToken, requireAdminOrActionToken, async (req, res) => {
  const catId = req.params.id;
  try {
    await db.runAsync('UPDATE categories SET parent_id = NULL WHERE parent_id = ?', [catId]);
    await db.runAsync('DELETE FROM categories WHERE id = ?', [catId]);
    res.json({ success: true, message: 'تم حذف الفئة/القسم بنجاح' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في حذف الفئة' });
  }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET /api/users/reps (Admin only)
router.get('/reps', verifyToken, requireAdmin, async (req, res) => {
  try {
    const reps = await db.allAsync(`
      SELECT u.id, u.name, u.username, u.phone, u.status, u.is_on_trip, 
             u.current_lat, u.current_lng, u.last_active, u.created_at,
             t.id as active_trip_id, t.start_time as trip_start_time
      FROM users u
      LEFT JOIN trips t ON t.rep_id = u.id AND t.status = 'in_progress'
      WHERE u.role = 'rep'
      ORDER BY u.name ASC
    `);
    res.json({ success: true, reps });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المناديب' });
  }
});

// POST /api/users/reps (Admin only)
router.post('/reps', verifyToken, requireAdmin, async (req, res) => {
  const { name, username, password, phone } = req.body;

  if (!name || !username || !password) {
    return res.status(400).json({ success: false, message: 'الاسم واسم المستخدم وكلمة المرور مطلوبة' });
  }

  try {
    const existing = await db.getAsync('SELECT id FROM users WHERE username = ?', [username.trim()]);
    if (existing) {
      return res.status(400).json({ success: false, message: 'اسم المستخدم مسجل مسبقاً' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.runAsync(
      `INSERT INTO users (name, username, password_hash, role, phone)
       VALUES (?, ?, ?, 'rep', ?)`,
      [name.trim(), username.trim(), passwordHash, phone ? phone.trim() : '']
    );

    const newRep = await db.getAsync(
      'SELECT id, name, username, phone, status, is_on_trip, created_at FROM users WHERE id = ?',
      [result.lastID]
    );

    res.status(201).json({ success: true, message: 'تم إضافة المندوب بنجاح', rep: newRep });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في إنشاء حساب المندوب' });
  }
});

// PUT /api/users/reps/:id (Admin only)
router.put('/reps/:id', verifyToken, requireAdmin, async (req, res) => {
  const { name, phone, password, status } = req.body;
  const repId = req.params.id;

  try {
    if (password && password.trim().length > 0) {
      const passwordHash = await bcrypt.hash(password, 10);
      await db.runAsync(
        `UPDATE users SET name = ?, phone = ?, password_hash = ?, status = ? WHERE id = ? AND role = 'rep'`,
        [name.trim(), phone ? phone.trim() : '', passwordHash, status || 'active', repId]
      );
    } else {
      await db.runAsync(
        `UPDATE users SET name = ?, phone = ?, status = ? WHERE id = ? AND role = 'rep'`,
        [name.trim(), phone ? phone.trim() : '', status || 'active', repId]
      );
    }

    const updated = await db.getAsync('SELECT id, name, username, phone, status FROM users WHERE id = ?', [repId]);
    res.json({ success: true, message: 'تم تحديث بيانات المندوب بنجاح', rep: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تحديث حساب المندوب' });
  }
});

// DELETE /api/users/reps/:id (Admin only)
router.delete('/reps/:id', verifyToken, requireAdmin, async (req, res) => {
  const repId = req.params.id;
  try {
    const activeTrip = await db.getAsync(`SELECT id FROM trips WHERE rep_id = ? AND status = 'in_progress'`, [repId]);
    if (activeTrip) {
      return res.status(400).json({ success: false, message: 'لا يمكن حذف المندوب أثناء وجود رحلة جارية' });
    }

    await db.runAsync(`UPDATE users SET status = 'inactive' WHERE id = ?`, [repId]);
    res.json({ success: true, message: 'تم تعطيل حساب المندوب بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في حذف المندوب' });
  }
});

module.exports = router;

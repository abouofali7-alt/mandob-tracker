const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../config/db');
const { JWT_SECRET, verifyToken } = require('../middleware/auth');

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
  }

  try {
    const user = await db.getAsync('SELECT * FROM users WHERE username = ? AND status = "active"', [username.trim()]);
    if (!user) {
      return res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }

    // Lockout checks for non-admin accounts
    if (user.role !== 'admin') {
      // 1. Check approved leave covering today
      const activeLeave = await db.getAsync(`
        SELECT el.*, e.name as employee_name
        FROM employee_leaves el
        LEFT JOIN employees e ON el.employee_id = e.id
        WHERE (el.user_id = ? OR (el.employee_id IS NOT NULL AND el.employee_id = ?))
          AND el.status = 'approved'
          AND date('now', 'localtime') BETWEEN date(el.start_date) AND date(el.end_date)
      `, [user.id, user.employee_id || 0]);

      if (activeLeave) {
        return res.status(403).json({
          success: false,
          locked: true,
          lock_reason: 'on_leave',
          message: `عذراً، حسابك غير نشط اليوم لوجود إجازة رسمية معتمدة من الإدارة (من ${activeLeave.start_date} إلى ${activeLeave.end_date}). نتمنى لك إجازة سعيدة!`
        });
      }

      // 2. Check if clocked out today (for this user OR any account linked to this employee)
      const clockoutCheck = await db.getAsync(`
        SELECT ea.*, s.value as lockout_enabled
        FROM employee_attendance ea
        LEFT JOIN system_settings s ON s.key = 'clock_out_lockout_enabled'
        WHERE (ea.user_id = ? OR (ea.employee_id IS NOT NULL AND ea.employee_id = ?))
          AND ea.attendance_date = date('now', 'localtime')
          AND ea.clock_out IS NOT NULL
        ORDER BY ea.id DESC LIMIT 1
      `, [user.id, user.employee_id || 0]);

      if (clockoutCheck && clockoutCheck.lockout_enabled !== '0') {
        const outTime = clockoutCheck.clock_out.includes(' ') ? clockoutCheck.clock_out.split(' ')[1] : clockoutCheck.clock_out;
        return res.status(403).json({
          success: false,
          locked: true,
          lock_reason: 'clocked_out',
          message: `تم تسجيل انصرافك لهذا اليوم في تمام الساعة ${outTime}. تم إلغاء تنشيط الحساب حتى بدء موعد دوام الغد.`
        });
      }
    }

    const token = jwt.sign(
      {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        phone: user.phone
      },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    // Update last_active
    await db.runAsync('UPDATE users SET last_active = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);

    let parsedPermissions = [];
    try {
      parsedPermissions = user.permissions ? (typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions) : [];
    } catch (e) {
      parsedPermissions = [];
    }

    let fingerprintCred = user.fingerprint_credential || null;
    let facePhoto = user.face_photo || null;

    if ((!fingerprintCred || !facePhoto) && user.employee_id) {
      const linkedBio = await db.getAsync(`
        SELECT fingerprint_credential, face_photo FROM users 
        WHERE employee_id = ? AND (fingerprint_credential IS NOT NULL OR face_photo IS NOT NULL)
        ORDER BY id ASC LIMIT 1
      `, [user.employee_id]);
      if (linkedBio) {
        if (!fingerprintCred) fingerprintCred = linkedBio.fingerprint_credential;
        if (!facePhoto) facePhoto = linkedBio.face_photo;
      }
    }

    res.json({
      success: true,
      message: 'تم تسجيل الدخول بنجاح',
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        phone: user.phone,
        job_title: user.job_title || '',
        permissions: parsedPermissions,
        sales_department: user.sales_department || null,
        sidebar_order: user.sidebar_order ? (typeof user.sidebar_order === 'string' ? JSON.parse(user.sidebar_order) : user.sidebar_order) : null,
        is_on_trip: user.is_on_trip,
        employee_id: user.employee_id || null,
        fingerprint_credential: fingerprintCred,
        face_photo: facePhoto
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم أثناء تسجيل الدخول' });
  }
});

// GET /api/auth/me
router.get('/me', verifyToken, async (req, res) => {
  try {
    const user = await db.getAsync('SELECT id, name, username, role, phone, job_title, permissions, sales_department, sidebar_order, sidebar_baskets, is_on_trip, current_lat, current_lng, last_active, employee_id, fingerprint_credential, face_photo FROM users WHERE id = ?', [req.user.id]);
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    let fingerprintCred = user.fingerprint_credential || null;
    let facePhoto = user.face_photo || null;

    if ((!fingerprintCred || !facePhoto) && user.employee_id) {
      const linkedBio = await db.getAsync(`
        SELECT fingerprint_credential, face_photo FROM users 
        WHERE employee_id = ? AND (fingerprint_credential IS NOT NULL OR face_photo IS NOT NULL)
        ORDER BY id ASC LIMIT 1
      `, [user.employee_id]);
      if (linkedBio) {
        if (!fingerprintCred) fingerprintCred = linkedBio.fingerprint_credential;
        if (!facePhoto) facePhoto = linkedBio.face_photo;
      }
    }

    let parsedPermissions = [];
    try {
      parsedPermissions = user.permissions ? (typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions) : [];
    } catch (e) {
      parsedPermissions = [];
    }
    let parsedSidebarOrder = null;
    try {
      parsedSidebarOrder = user.sidebar_order ? (typeof user.sidebar_order === 'string' ? JSON.parse(user.sidebar_order) : user.sidebar_order) : null;
    } catch (e) {
      parsedSidebarOrder = null;
    }
    let parsedSidebarBaskets = [];
    try {
      parsedSidebarBaskets = user.sidebar_baskets ? (typeof user.sidebar_baskets === 'string' ? JSON.parse(user.sidebar_baskets) : user.sidebar_baskets) : [];
      if (!Array.isArray(parsedSidebarBaskets)) parsedSidebarBaskets = [];
    } catch (e) {
      parsedSidebarBaskets = [];
    }

    // Check lock state for non-admins
    let isLocked = false;
    let lockReason = null;
    let activeLeave = null;

    if (user.role !== 'admin') {
      activeLeave = await db.getAsync(`
        SELECT el.*, e.name as employee_name
        FROM employee_leaves el
        LEFT JOIN employees e ON el.employee_id = e.id
        WHERE (el.user_id = ? OR (el.employee_id IS NOT NULL AND el.employee_id = ?))
          AND el.status = 'approved'
          AND date('now', 'localtime') BETWEEN date(el.start_date) AND date(el.end_date)
      `, [user.id, user.employee_id || 0]);

      if (activeLeave) {
        isLocked = true;
        lockReason = 'on_leave';
      } else {
        const todayAtt = await db.getAsync(`
          SELECT ea.*, s.value as lockout_enabled
          FROM employee_attendance ea
          LEFT JOIN system_settings s ON s.key = 'clock_out_lockout_enabled'
          WHERE (ea.user_id = ? OR (ea.employee_id IS NOT NULL AND ea.employee_id = ?))
            AND ea.attendance_date = date('now', 'localtime')
          ORDER BY ea.id DESC LIMIT 1
        `, [user.id, user.employee_id || 0]);

        if (todayAtt && todayAtt.clock_out && todayAtt.lockout_enabled !== '0') {
          isLocked = true;
          lockReason = 'clocked_out';
        }
      }
    }

    res.json({ 
      success: true, 
      user: { 
        ...user, 
        permissions: parsedPermissions, 
        sidebar_order: parsedSidebarOrder,
        sidebar_baskets: parsedSidebarBaskets,
        fingerprint_credential: fingerprintCred,
        face_photo: facePhoto
      },
      is_locked: isLocked,
      lock_reason: lockReason,
      active_leave: activeLeave
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المستخدم' });
  }
});

module.exports = router;

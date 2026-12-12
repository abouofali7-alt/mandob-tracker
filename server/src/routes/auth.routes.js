const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../config/db');
const { JWT_SECRET, verifyToken } = require('../middleware/auth');
const { loginIpHitLimiter, loginAccountLimiter, forgotPasswordLimiter } = require('../middleware/security');

// A stolen token is only usable until it expires, so the default lifetime is one week rather
// than the previous 30 days. Override with JWT_EXPIRES_IN (e.g. '12h' or '30d').
const JWT_EXPIRES_IN = (process.env.JWT_EXPIRES_IN || '7d').trim();
const {
  getCairoTimeData,
  getShiftContext,
  getAttendanceSettings,
  resolveEffectiveShift
} = require('../utils/shiftTime');

async function checkUserLockState(user) {
  if (!user || user.role === 'admin') {
    return { isLocked: false, lockReason: null, activeLeave: null, clockOutTime: null };
  }

  const { dateStr, timeStr } = getCairoTimeData();
  const activeLeave = await db.getAsync(`
    SELECT el.*, e.name as employee_name
    FROM employee_leaves el
    LEFT JOIN employees e ON el.employee_id = e.id
    WHERE (el.user_id = ? OR (el.employee_id IS NOT NULL AND el.employee_id = ?))
      AND el.status = 'approved'
      AND date(?) BETWEEN date(el.start_date) AND date(el.end_date)
  `, [user.id, user.employee_id || 0, dateStr]);

  if (activeLeave) {
    return { isLocked: true, lockReason: 'on_leave', activeLeave, clockOutTime: null };
  }

  const settings = await getAttendanceSettings(db);
  const { startTime, endTime } = resolveEffectiveShift(user, settings);
  const shiftCtx = getShiftContext({ startTime, endTime, nowDateStr: dateStr, nowTimeStr: timeStr });

  const shiftAtt = await db.getAsync(`
    SELECT ea.*
    FROM employee_attendance ea
    WHERE (ea.user_id = ? OR (ea.employee_id IS NOT NULL AND ea.employee_id = ?))
      AND ea.attendance_date = ?
    ORDER BY ea.id DESC LIMIT 1
  `, [user.id, user.employee_id || 0, shiftCtx.shiftDate]);

  if (shiftAtt && shiftAtt.clock_out && settings.clock_out_lockout_enabled !== '0') {
    const outTime = shiftAtt.clock_out.includes(' ') ? shiftAtt.clock_out.split(' ')[1] : shiftAtt.clock_out;
    return { isLocked: true, lockReason: 'clocked_out', activeLeave: null, clockOutTime: outTime };
  }

  return { isLocked: false, lockReason: null, activeLeave: null, clockOutTime: null };
}

// POST /api/auth/login
router.post('/login', loginIpHitLimiter, loginAccountLimiter, async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
  }

  try {
    const user = await db.getAsync("SELECT * FROM users WHERE username = ? AND status = 'active'", [username.trim()]);
    if (!user) {
      return res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }

    // Lockout checks for non-admin accounts
    const lockState = await checkUserLockState(user);
    if (lockState.isLocked && lockState.lockReason === 'on_leave') {
      return res.status(403).json({
        success: false,
        locked: true,
        lock_reason: 'on_leave',
        message: `عذراً، حسابك غير نشط اليوم لوجود إجازة رسمية معتمدة من الإدارة (من ${lockState.activeLeave.start_date} إلى ${lockState.activeLeave.end_date}). نتمنى لك إجازة سعيدة!`
      });
    }
    if (lockState.isLocked && lockState.lockReason === 'clocked_out') {
      return res.status(403).json({
        success: false,
        locked: true,
        lock_reason: 'clocked_out',
        message: `تم تسجيل انصرافك لهذا الدوام في تمام الساعة ${lockState.clockOutTime}. تم إلغاء تنشيط الحساب حتى بدء موعد الدوام التالي.`
      });
    }

    // A day the manager announced as a holiday closes employee accounts for that day.
    if (user.role !== 'admin') {
      const { resolveDayStatus } = require('../utils/workday');
      const { getCairoTimeData } = require('../utils/shiftTime');
      const dayStatus = await resolveDayStatus(db, getCairoTimeData().dateStr);
      if (dayStatus.status === 'holiday') {
        return res.status(403).json({
          success: false,
          locked: true,
          lock_reason: 'holiday',
          message: `اليوم إجازة (${dayStatus.name || 'إجازة معلنة من الإدارة'}) — لا يمكن تسجيل الحضور أو فتح الحساب في هذا اليوم.`
        });
      }
    }

    const token = jwt.sign(
      {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        phone: user.phone,
        tv: Number(user.token_version || 1)
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    // Update last_active
    await db.runAsync('UPDATE users SET last_active = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);

    let parsedPermissions = [];
    try {
      parsedPermissions = user.permissions ? (typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions) : [];
    } catch (e) {
      parsedPermissions = [];
    }

    // The face photo can be several megabytes of base64; it must never be shipped on every
    // login/session restore. Only the small credential id is needed here.
    let fingerprintCred = user.fingerprint_credential || null;
    if (!fingerprintCred && user.employee_id) {
      const linkedBio = await db.getAsync(`
        SELECT fingerprint_credential FROM users
        WHERE employee_id = ? AND fingerprint_credential IS NOT NULL
        ORDER BY id ASC LIMIT 1
      `, [user.employee_id]);
      if (linkedBio) fingerprintCred = linkedBio.fingerprint_credential;
    }

    // Valid credentials: clear the brute-force counter for this account.
    if (req.rateLimit && typeof req.rateLimit.reset === 'function') {
      req.rateLimit.reset();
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
        fingerprint_credential: fingerprintCred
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
    const user = await db.getAsync('SELECT id, name, username, role, phone, job_title, permissions, sales_department, sidebar_order, sidebar_baskets, is_on_trip, current_lat, current_lng, last_active, employee_id, fingerprint_credential FROM users WHERE id = ?', [req.user.id]);
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    // Never return the stored face photo here: it is up to 5 MB of base64 and /me is called
    // on every app start. The small credential id is all the client needs.
    let fingerprintCred = user.fingerprint_credential || null;
    if (!fingerprintCred && user.employee_id) {
      const linkedBio = await db.getAsync(`
        SELECT fingerprint_credential FROM users
        WHERE employee_id = ? AND fingerprint_credential IS NOT NULL
        ORDER BY id ASC LIMIT 1
      `, [user.employee_id]);
      if (linkedBio) fingerprintCred = linkedBio.fingerprint_credential;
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
    const lockState = await checkUserLockState(user);

    res.json({ 
      success: true, 
      user: { 
        ...user, 
        permissions: parsedPermissions, 
        sidebar_order: parsedSidebarOrder,
        sidebar_baskets: parsedSidebarBaskets,
        fingerprint_credential: fingerprintCred
      },
      is_locked: lockState.isLocked,
      lock_reason: lockState.lockReason,
      active_leave: lockState.activeLeave
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المستخدم' });
  }
});

// POST /api/auth/logout - Revoke all currently issued JWTs for this user
router.post('/logout', verifyToken, async (req, res) => {
  try {
    await db.runAsync('UPDATE users SET token_version = COALESCE(token_version, 1) + 1 WHERE id = ?', [req.user.id]);
    res.json({ success: true, message: 'تم تسجيل الخروج وإبطال التوكنات السابقة بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في إنهاء الجلسة' });
  }
});

// POST /api/auth/forgot-password - Public. Raises a request for the admins to review.
// There is no e-mail/SMS delivery in this deployment, and the response never reveals
// whether the username exists.
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
  const usernameRaw = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const genericResponse = {
    success: true,
    message: 'إذا كان الحساب موجوداً، فقد تم إبلاغ الإدارة بطلب إعادة تعيين كلمة المرور. يرجى مراجعة المدير العام.'
  };

  if (!usernameRaw) return res.json(genericResponse);

  try {
    const user = await db.getAsync(
      "SELECT id, username FROM users WHERE username = ? AND status = 'active'",
      [usernameRaw]
    );

    if (user) {
      const pending = await db.getAsync(
        "SELECT id FROM password_reset_requests WHERE user_id = ? AND status = 'pending'",
        [user.id]
      );
      if (!pending) {
        await db.runAsync(
          "INSERT INTO password_reset_requests (user_id, username, status) VALUES (?, ?, 'pending')",
          [user.id, user.username]
        );
        const io = req.app.get('io');
        if (io) {
          io.to('role:admin').emit('password-reset-requested', { user_id: user.id, username: user.username });
        }
      }
    }
  } catch (err) {
    console.error('Forgot password error:', err);
  }

  // Identical answer in every branch.
  return res.json(genericResponse);
});

module.exports = router;

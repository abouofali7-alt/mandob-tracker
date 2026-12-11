const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { db } = require('../config/db');
const { safeErrorMessage } = require('../utils/securityHelpers');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');
const { isValidRasterImageDataUrl } = require('../utils/securityHelpers');
const {
  addDays,
  getCairoTimeData,
  getShiftContext,
  getAttendanceSettings,
  resolveEffectiveShift
} = require('../utils/shiftTime');

// GET /api/users/reps (Admin only)
router.get('/reps', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { dateStr, timeStr } = getCairoTimeData();
    const yesterdayStr = addDays(dateStr, -1);
    const companySettings = await getAttendanceSettings(db);

    const rawReps = await db.allAsync(`
      SELECT u.id, u.name, u.username, u.phone, u.status, u.is_on_trip, 
             u.current_lat, u.current_lng, u.last_active, u.created_at,
             u.employee_id, emp.name as employee_name, emp.code as employee_code,
             u.employment_type, u.default_commission_type, u.default_commission_value, u.piece_rate_balance,
             u.work_start_time, u.work_end_time,
             ot.active_trip_id, ot.trip_start_time,
             COALESCE(ot.open_trips_count, 0) as open_trips_count,
             COALESCE(ot.paused_trips_count, 0) as paused_trips_count,
             CASE WHEN el.id IS NOT NULL THEN 1 ELSE 0 END as is_on_leave,
             el.reason as leave_reason
      FROM users u
      LEFT JOIN employees emp ON u.employee_id = emp.id
      LEFT JOIN (
        SELECT rep_link.rep_id,
               COUNT(DISTINCT rep_link.trip_id) as open_trips_count,
               COUNT(DISTINCT CASE WHEN rep_link.status = 'paused' THEN rep_link.trip_id END) as paused_trips_count,
               COALESCE(
                 MAX(CASE WHEN rep_link.status = 'in_progress' THEN rep_link.trip_id END),
                 MAX(rep_link.trip_id)
               ) as active_trip_id,
               MAX(CASE WHEN rep_link.status = 'in_progress' THEN rep_link.start_time END) as trip_start_time
        FROM (
          SELECT t.id as trip_id, t.rep_id, t.status, t.start_time
          FROM trips t
          WHERE t.status IN ('pending_start', 'in_progress', 'paused', 'returned', 'prepared')
          UNION
          SELECT tr.trip_id, tr.rep_id, t.status, t.start_time
          FROM trip_reps tr
          JOIN trips t ON t.id = tr.trip_id
          WHERE t.status IN ('pending_start', 'in_progress', 'paused', 'returned', 'prepared')
        ) rep_link
        GROUP BY rep_link.rep_id
      ) ot ON ot.rep_id = u.id
      LEFT JOIN (
        SELECT el_in.id, el_in.user_id, el_in.employee_id, el_in.reason
        FROM employee_leaves el_in
        JOIN (
          SELECT MAX(id) as max_id
          FROM employee_leaves
          WHERE status = 'approved' AND date(?) BETWEEN date(start_date) AND date(end_date)
          GROUP BY COALESCE(user_id, employee_id)
        ) latest_el ON el_in.id = latest_el.max_id
      ) el ON (el.user_id = u.id OR (u.employee_id IS NOT NULL AND el.employee_id = u.employee_id))
      WHERE u.role = 'rep'
      ORDER BY u.name ASC
    `, [dateStr]);

    const recentAttRows = await db.allAsync(`
      SELECT user_id, employee_id, attendance_date, clock_in, clock_out, status
      FROM employee_attendance
      WHERE attendance_date IN (?, ?)
      ORDER BY id DESC
    `, [dateStr, yesterdayStr]);

    const reps = rawReps.map((rep) => {
      const { startTime, endTime } = resolveEffectiveShift(rep, companySettings);
      const shiftCtx = getShiftContext({ startTime, endTime, nowDateStr: dateStr, nowTimeStr: timeStr });

      const att = recentAttRows.find(
        (a) => a.attendance_date === shiftCtx.shiftDate &&
               (a.user_id === rep.id || (rep.employee_id && a.employee_id === rep.employee_id))
      );

      const isClockedOut = att && att.clock_out ? 1 : 0;
      let availabilityStatus = 'available';
      if (rep.employment_type === 'piece_rate') {
        if (rep.is_on_trip === 1 || rep.active_trip_id) availabilityStatus = 'busy_trip';
        else if (rep.status !== 'active') availabilityStatus = 'inactive';
      } else {
        if (rep.is_on_trip === 1 || rep.active_trip_id) availabilityStatus = 'busy_trip';
        else if (isClockedOut) availabilityStatus = 'clocked_out';
        else if (rep.is_on_leave) availabilityStatus = 'on_leave';
        else if (rep.status !== 'active') availabilityStatus = 'inactive';
      }

      return {
        ...rep,
        work_start_time: startTime,
        work_end_time: endTime,
        today_clock_in: att?.clock_in || null,
        today_clock_out: att?.clock_out || null,
        today_attendance_status: att?.status || null,
        is_clocked_out: isClockedOut,
        availability_status: availabilityStatus
      };
    });

    res.json({ success: true, reps });
  } catch (err) {
    console.error('Error in /api/users/reps:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المناديب: ' + err.message });
  }
});

// POST /api/users/reps (Admin only)
router.post('/reps', verifyToken, requireAdmin, async (req, res) => {
  const { 
    name, 
    username, 
    password, 
    phone, 
    employee_id = null,
    employment_type = 'salary',
    default_commission_type = 'fixed',
    default_commission_value = 0
  } = req.body;

  if (!name || !username || !password) {
    return res.status(400).json({ success: false, message: 'الاسم واسم المستخدم وكلمة المرور مطلوبة' });
  }
  if (!isValidRasterImageDataUrl(face_photo)) {
    return res.status(400).json({ success: false, message: 'صيغة صورة الوجه غير صالحة أو حجمها يتجاوز الحد المسموح (PNG/JPEG/WEBP حتى 5MB)' });
  }

  try {
    const existing = await db.getAsync('SELECT id FROM users WHERE username = ?', [username.trim()]);
    if (existing) {
      return res.status(400).json({ success: false, message: 'اسم المستخدم مسجل مسبقاً' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const resolvedEmpId = employee_id ? Number(employee_id) : null;

    let repFace = null;
    let repFingerprint = null;
    if (resolvedEmpId) {
      const existingBio = await db.getAsync(`
        SELECT face_photo, fingerprint_credential FROM users 
        WHERE employee_id = ? AND (face_photo IS NOT NULL OR fingerprint_credential IS NOT NULL)
        ORDER BY id ASC LIMIT 1
      `, [resolvedEmpId]);
      if (existingBio) {
        repFace = existingBio.face_photo || null;
        repFingerprint = existingBio.fingerprint_credential || null;
      }
    }

    const companySettings = await getAttendanceSettings(db);
    const result = await db.runAsync(
      `INSERT INTO users (
        name, username, password_hash, role, phone, employee_id, face_photo, fingerprint_credential,
        employment_type, default_commission_type, default_commission_value, piece_rate_balance,
        work_start_time, work_end_time
      ) VALUES (?, ?, ?, 'rep', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        name.trim(), 
        username.trim(), 
        passwordHash, 
        phone ? phone.trim() : '', 
        resolvedEmpId, 
        repFace, 
        repFingerprint,
        employment_type === 'piece_rate' ? 'piece_rate' : 'salary',
        ['percent', 'fixed', 'item_commissions'].includes(default_commission_type) ? default_commission_type : 'fixed',
        Number(default_commission_value) || 0,
        companySettings.work_start_time || '09:00',
        companySettings.work_end_time || '17:00'
      ]
    );

    const newRep = await db.getAsync(
      'SELECT id, name, username, phone, status, is_on_trip, employee_id, employment_type, default_commission_type, default_commission_value, piece_rate_balance, created_at FROM users WHERE id = ?',
      [result.lastID]
    );

    res.status(201).json({ success: true, message: 'تم إضافة المندوب بنجاح', rep: newRep });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في إنشاء حساب المندوب' });
  }
});

// Helper: validate non-empty unique username on update
async function resolveUpdatedUsername(username, existingUsername, userId) {
  if (username === undefined) return existingUsername;
  const trimmed = String(username).trim();
  if (!trimmed) {
    const err = new Error('اسم الدخول (Username) مطلوب');
    err.statusCode = 400;
    throw err;
  }
  const conflict = await db.getAsync(
    'SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?',
    [trimmed, userId]
  );
  if (conflict) {
    const err = new Error('اسم الدخول مستخدم بالفعل لحساب آخر');
    err.statusCode = 400;
    throw err;
  }
  return trimmed;
}

// PUT /api/users/reps/:id (Admin only)
router.put('/reps/:id', verifyToken, requireAdmin, async (req, res) => {
  const { 
    name, 
    username,
    phone, 
    password, 
    status, 
    employee_id,
    employment_type,
    default_commission_type,
    default_commission_value
  } = req.body;
  const repId = req.params.id;

  try {
    const existingRep = await db.getAsync('SELECT * FROM users WHERE id = ?', [repId]);
    if (!existingRep) {
      return res.status(404).json({ success: false, message: 'المندوب غير موجود' });
    }

    const finalUsername = await resolveUpdatedUsername(username, existingRep.username, repId);
    const finalEmpId = employee_id !== undefined ? (employee_id ? Number(employee_id) : null) : existingRep.employee_id;
    const finalEmploymentType = employment_type !== undefined ? (employment_type === 'piece_rate' ? 'piece_rate' : 'salary') : (existingRep.employment_type || 'salary');
    const finalCommType = default_commission_type !== undefined ? (['percent', 'fixed', 'item_commissions'].includes(default_commission_type) ? default_commission_type : 'fixed') : (existingRep.default_commission_type || 'fixed');
    const finalCommValue = default_commission_value !== undefined ? Number(default_commission_value) : (existingRep.default_commission_value || 0);

    if (password && password.trim().length > 0) {
      const passwordHash = await bcrypt.hash(password.trim(), 10);
      await db.runAsync(
        `UPDATE users 
         SET name = ?, username = ?, phone = ?, password_hash = ?, status = ?, employee_id = ?,
             employment_type = ?, default_commission_type = ?, default_commission_value = ?,
             token_version = COALESCE(token_version, 1) + 1
         WHERE id = ? AND role = 'rep'`,
        [name.trim(), finalUsername, phone ? phone.trim() : '', passwordHash, status || 'active', finalEmpId, finalEmploymentType, finalCommType, finalCommValue, repId]
      );
    } else {
      const shouldRevoke = (status && status !== existingRep.status);
      await db.runAsync(
        `UPDATE users 
         SET name = ?, username = ?, phone = ?, status = ?, employee_id = ?,
             employment_type = ?, default_commission_type = ?, default_commission_value = ?,
             token_version = COALESCE(token_version, 1) + ?
         WHERE id = ? AND role = 'rep'`,
        [name.trim(), finalUsername, phone ? phone.trim() : '', status || 'active', finalEmpId, finalEmploymentType, finalCommType, finalCommValue, shouldRevoke ? 1 : 0, repId]
      );
    }

    const updated = await db.getAsync(
      'SELECT id, name, username, phone, status, employee_id, employment_type, default_commission_type, default_commission_value, piece_rate_balance FROM users WHERE id = ?',
      [repId]
    );
    res.json({ success: true, message: 'تم تحديث بيانات المندوب بنجاح', rep: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: safeErrorMessage(err, 'خطأ في تحديث حساب المندوب') });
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

    await db.runAsync(`UPDATE users SET status = 'inactive', token_version = COALESCE(token_version, 1) + 1 WHERE id = ?`, [repId]);
    res.json({ success: true, message: 'تم تعطيل حساب المندوب بنجاح' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في حذف المندوب' });
  }
});


// ==========================================
// COMPREHENSIVE USERS & PERMISSIONS ROUTES
// ==========================================

// GET /api/users - List all users (Admin or users_manage permission)
router.get('/', verifyToken, async (req, res) => {
  if (req.user.role !== 'admin' && !(req.user.permissions && req.user.permissions.includes('users'))) {
    return res.status(403).json({ success: false, message: 'غير مصرح لك بإدارة الحسابات' });
  }

  try {
    const users = await db.allAsync(`
      SELECT u.id, u.name, u.username, u.role, u.phone, u.job_title, u.permissions, u.status, 
             u.sales_department, u.is_on_trip, u.current_lat, u.current_lng, u.last_active, u.created_at,
             u.employee_id, emp.name as employee_name, emp.code as employee_code,
             CASE WHEN u.face_photo IS NOT NULL AND u.face_photo != '' THEN 1 ELSE 0 END AS has_face_photo,
             u.fingerprint_credential, u.work_start_time, u.work_end_time
      FROM users u
      LEFT JOIN employees emp ON u.employee_id = emp.id
      ORDER BY u.id ASC
    `);

    const formatted = users.map(u => {
      let perms = [];
      try {
        perms = u.permissions ? (typeof u.permissions === 'string' ? JSON.parse(u.permissions) : u.permissions) : [];
      } catch (e) {
        perms = [];
      }
      return { ...u, permissions: perms };
    });

    res.json({ success: true, users: formatted });
  } catch (err) {
    console.error('Error fetching users:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المستخدمين' });
  }
});

// POST /api/users - Create a new user with role & permissions (Admin only)
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  const { 
    name, username, password, phone = '', role = 'custom', 
    job_title = '', permissions = [], employee_id = null, 
    sales_department = null,
    face_photo = null, fingerprint_credential = null,
    work_start_time, work_end_time
  } = req.body;

  if (!name || !username || !password) {
    return res.status(400).json({ success: false, message: 'الاسم واسم المستخدم وكلمة المرور مطلوبة' });
  }
  if (!isValidRasterImageDataUrl(face_photo)) {
    return res.status(400).json({ success: false, message: 'صيغة صورة الوجه غير صالحة أو حجمها يتجاوز الحد المسموح (PNG/JPEG/WEBP حتى 5MB)' });
  }

  try {
    const existing = await db.getAsync('SELECT id FROM users WHERE username = ?', [username.trim()]);
    if (existing) {
      return res.status(400).json({ success: false, message: 'اسم المستخدم مسجل مسبقاً، اختر اسماً آخر' });
    }

    const companySettings = await getAttendanceSettings(db);
    const resolvedStartTime = work_start_time || companySettings.work_start_time || '09:00';
    const resolvedEndTime = work_end_time || companySettings.work_end_time || '17:00';
    if (resolvedStartTime === resolvedEndTime) {
      return res.status(400).json({ success: false, message: 'لا يمكن أن يكون موعد الحضور مطابقاً تماماً لموعد الانصراف' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const permsJson = JSON.stringify(Array.isArray(permissions) ? permissions : []);
    // Admin is Project Owner & First Partner, never linked as an employee
    const resolvedEmpId = (role === 'admin') ? null : (employee_id ? Number(employee_id) : null);
    const resolvedSalesDept = sales_department ? sales_department.trim() : null;

    let finalFace = face_photo || null;
    let finalFingerprint = fingerprint_credential || null;

    if (resolvedEmpId && (!finalFace || !finalFingerprint)) {
      const existingBio = await db.getAsync(`
        SELECT face_photo, fingerprint_credential FROM users 
        WHERE employee_id = ? AND (face_photo IS NOT NULL OR fingerprint_credential IS NOT NULL)
        ORDER BY id ASC LIMIT 1
      `, [resolvedEmpId]);
      if (existingBio) {
        if (!finalFace && existingBio.face_photo) finalFace = existingBio.face_photo;
        if (!finalFingerprint && existingBio.fingerprint_credential) finalFingerprint = existingBio.fingerprint_credential;
      }
    }

    const result = await db.runAsync(`
      INSERT INTO users (
        name, username, password_hash, role, phone, job_title, permissions, 
        employee_id, sales_department, face_photo, fingerprint_credential, 
        work_start_time, work_end_time, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `, [
      name.trim(),
      username.trim(),
      passwordHash,
      role || 'custom',
      phone ? phone.trim() : '',
      job_title ? job_title.trim() : '',
      permsJson,
      resolvedEmpId,
      resolvedSalesDept,
      finalFace,
      finalFingerprint,
      resolvedStartTime,
      resolvedEndTime
    ]);

    const created = await db.getAsync(
      'SELECT id, name, username, role, phone, job_title, permissions, sales_department, face_photo, fingerprint_credential, work_start_time, work_end_time, status, created_at FROM users WHERE id = ?',
      [result.lastID]
    );

    let perms = [];
    try {
      perms = JSON.parse(created.permissions || '[]');
    } catch (e) {}

    res.status(201).json({
      success: true,
      message: 'تم إنشاء الحساب بنجاح مع حفظ البصمة البيومترية ومواعيد العمل',
      user: { ...created, permissions: perms }
    });
  } catch (err) {
    console.error('Error creating user:', err);
    res.status(500).json({ success: false, message: 'خطأ في إنشاء الحساب: ' + err.message });
  }
});

// PUT /api/users/sidebar-order - Save current user's customized sidebar tab order & baskets
router.put('/sidebar-order', verifyToken, async (req, res) => {
  const { sidebar_order, sidebar_baskets } = req.body;

  if (sidebar_order !== undefined && sidebar_order !== null && !Array.isArray(sidebar_order)) {
    return res.status(400).json({ success: false, message: 'قائمة الترتيب غير صحيحة' });
  }
  if (sidebar_baskets !== undefined && sidebar_baskets !== null && !Array.isArray(sidebar_baskets)) {
    return res.status(400).json({ success: false, message: 'بيانات السلات غير صحيحة' });
  }

  try {
    const hasOrder = sidebar_order !== undefined;
    const hasBaskets = sidebar_baskets !== undefined;
    const orderVal = Array.isArray(sidebar_order) ? JSON.stringify(sidebar_order) : (sidebar_order === null ? null : undefined);
    const basketsVal = Array.isArray(sidebar_baskets) ? JSON.stringify(sidebar_baskets) : (sidebar_baskets === null ? null : undefined);

    if (hasOrder && hasBaskets) {
      await db.runAsync('UPDATE users SET sidebar_order = ?, sidebar_baskets = ? WHERE id = ?', [orderVal, basketsVal, req.user.id]);
    } else if (hasOrder) {
      await db.runAsync('UPDATE users SET sidebar_order = ? WHERE id = ?', [orderVal, req.user.id]);
    } else if (hasBaskets) {
      await db.runAsync('UPDATE users SET sidebar_baskets = ? WHERE id = ?', [basketsVal, req.user.id]);
    }

    res.json({
      success: true,
      message: 'تم حفظ ترتيب وسلات القائمة الجانبية بنجاح',
      sidebar_order: Array.isArray(sidebar_order) ? sidebar_order : null,
      sidebar_baskets: Array.isArray(sidebar_baskets) ? sidebar_baskets : null
    });
  } catch (err) {
    console.error('Error saving sidebar order/baskets:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ ترتيب القائمة: ' + err.message });
  }
});

// PUT /api/users/:id - Update user details, username, role, permissions, status, or reset password (Admin only)
router.put('/:id', verifyToken, requireAdmin, async (req, res) => {
  const userId = req.params.id;
  const { 
    name, username, phone, job_title, role, permissions, status, password, 
    employee_id, sales_department, face_photo, fingerprint_credential,
    work_start_time, work_end_time
  } = req.body;

  try {
    const existing = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    const newUsername = await resolveUpdatedUsername(username, existing.username, userId);
    const newName = name !== undefined ? name.trim() : existing.name;
    const newPhone = phone !== undefined ? phone.trim() : existing.phone;
    const newJob = job_title !== undefined ? job_title.trim() : existing.job_title;
    const newRole = role !== undefined ? role : existing.role;
    const newStatus = status !== undefined ? status : existing.status;

    if (Number(userId) === Number(req.user.id)) {
      if (newStatus !== 'active') {
        return res.status(400).json({ success: false, message: 'لا يمكنك تعطيل حسابك الحالي المسجل به الدخول' });
      }
      if (existing.role === 'admin' && newRole !== 'admin') {
        return res.status(400).json({ success: false, message: 'لا يمكنك إزالة صلاحية المدير العام عن حسابك الحالي' });
      }
    }

    const newPerms = permissions !== undefined ? JSON.stringify(permissions) : existing.permissions;
    // Admin is Project Owner & First Partner, never linked as an employee
    const finalEmpId = newRole === 'admin'
      ? null
      : (employee_id !== undefined ? (employee_id ? Number(employee_id) : null) : existing.employee_id);
    const finalSalesDept = sales_department !== undefined ? (sales_department ? sales_department.trim() : null) : existing.sales_department;
    let finalFacePhoto = face_photo !== undefined ? face_photo : existing.face_photo;
    let finalFingerprint = fingerprint_credential !== undefined ? fingerprint_credential : existing.fingerprint_credential;

    if (finalEmpId && (!finalFacePhoto || !finalFingerprint)) {
      const existingBio = await db.getAsync(`
        SELECT face_photo, fingerprint_credential FROM users 
        WHERE employee_id = ? AND id != ? AND (face_photo IS NOT NULL OR fingerprint_credential IS NOT NULL)
        ORDER BY id ASC LIMIT 1
      `, [finalEmpId, userId]);
      if (existingBio) {
        if (!finalFacePhoto && existingBio.face_photo) finalFacePhoto = existingBio.face_photo;
        if (!finalFingerprint && existingBio.fingerprint_credential) finalFingerprint = existingBio.fingerprint_credential;
      }
    }

    const finalStartTime = work_start_time !== undefined ? work_start_time : (existing.work_start_time || '09:00');
    const finalEndTime = work_end_time !== undefined ? work_end_time : (existing.work_end_time || '17:00');
    if (finalStartTime === finalEndTime) {
      return res.status(400).json({ success: false, message: 'لا يمكن أن يكون موعد الحضور مطابقاً تماماً لموعد الانصراف' });
    }

    if (face_photo !== undefined && !isValidRasterImageDataUrl(face_photo)) {
      return res.status(400).json({ success: false, message: 'صيغة صورة الوجه غير صالحة أو حجمها يتجاوز الحد المسموح (PNG/JPEG/WEBP حتى 5MB)' });
    }

    if (password && password.trim().length > 0) {
      const passwordHash = await bcrypt.hash(password.trim(), 10);
      await db.runAsync(`
        UPDATE users 
        SET name = ?, username = ?, phone = ?, job_title = ?, role = ?, permissions = ?, status = ?, 
            employee_id = ?, sales_department = ?, face_photo = ?, fingerprint_credential = ?,
            work_start_time = ?, work_end_time = ?, password_hash = ?,
            token_version = COALESCE(token_version, 1) + 1
        WHERE id = ?
      `, [
        newName, newUsername, newPhone, newJob, newRole, newPerms, newStatus, 
        finalEmpId, finalSalesDept, finalFacePhoto, finalFingerprint,
        finalStartTime, finalEndTime, passwordHash, userId
      ]);
    } else {
      const securityChanged = (newRole !== existing.role || newStatus !== existing.status || newPerms !== (existing.permissions || '[]'));
      await db.runAsync(`
        UPDATE users 
        SET name = ?, username = ?, phone = ?, job_title = ?, role = ?, permissions = ?, status = ?, 
            employee_id = ?, sales_department = ?, face_photo = ?, fingerprint_credential = ?,
            work_start_time = ?, work_end_time = ?,
            token_version = COALESCE(token_version, 1) + ?
        WHERE id = ?
      `, [
        newName, newUsername, newPhone, newJob, newRole, newPerms, newStatus, 
        finalEmpId, finalSalesDept, finalFacePhoto, finalFingerprint,
        finalStartTime, finalEndTime, securityChanged ? 1 : 0, userId
      ]);
    }

    const updated = await db.getAsync(
      'SELECT id, name, username, role, phone, job_title, permissions, sales_department, face_photo, fingerprint_credential, work_start_time, work_end_time, status, created_at FROM users WHERE id = ?',
      [userId]
    );

    let perms = [];
    try {
      perms = JSON.parse(updated.permissions || '[]');
    } catch (e) {}

    res.json({
      success: true,
      message: 'تم تحديث بيانات الحساب وبيانات الدخول بنجاح',
      user: { ...updated, permissions: perms }
    });
  } catch (err) {
    console.error('Error updating user:', err);
    res.status(err.statusCode || 500).json({ success: false, message: safeErrorMessage(err, 'خطأ في تحديث الحساب') });
  }
});

// DELETE /api/users/:id - Deactivate or Delete user (Admin only)
router.delete('/:id', verifyToken, requireAdmin, async (req, res) => {
  const userId = req.params.id;

  if (Number(userId) === Number(req.user.id)) {
    return res.status(400).json({ success: false, message: 'لا يمكن حذف الحساب الحالي المسجل به الدخول' });
  }

  try {
    const activeTrip = await db.getAsync("SELECT id FROM trips WHERE rep_id = ? AND status = 'in_progress'", [userId]);
    if (activeTrip) {
      return res.status(400).json({ success: false, message: 'لا يمكن حذف الحساب أثناء وجود رحلة أو عهدة جارية' });
    }

    // Toggle status to inactive or delete if no linked invoices/trips
    const linkedInvoices = await db.getAsync('SELECT COUNT(*) as count FROM invoices WHERE rep_id = ?', [userId]);
    const linkedTrips = await db.getAsync('SELECT COUNT(*) as count FROM trips WHERE rep_id = ?', [userId]);

    if ((linkedInvoices?.count || 0) > 0 || (linkedTrips?.count || 0) > 0) {
      await db.runAsync("UPDATE users SET status = 'inactive', token_version = COALESCE(token_version, 1) + 1 WHERE id = ?", [userId]);
      return res.json({ success: true, message: 'تم تعطيل الحساب بنجاح نظراً لوجود معاملات سابقة مرتبطة به' });
    } else {
      await db.runAsync('DELETE FROM users WHERE id = ?', [userId]);
      return res.json({ success: true, message: 'تم حذف الحساب نهائياً بنجاح' });
    }
  } catch (err) {
    console.error('Error deleting user:', err);
    res.status(500).json({ success: false, message: 'خطأ في حذف أو تعطيل الحساب' });
  }
});

// GET /api/users/password-reset-requests (Admin) - pending forgot-password requests
router.get('/password-reset-requests', verifyToken, requireAdmin, async (req, res) => {
  try {
    const requests = await db.allAsync(`
      SELECT prr.id, prr.user_id, prr.username, prr.status, prr.requested_at,
             u.name AS user_name, u.role, u.phone
      FROM password_reset_requests prr
      LEFT JOIN users u ON u.id = prr.user_id
      WHERE prr.status = 'pending'
      ORDER BY prr.requested_at ASC
    `);
    res.json({ success: true, requests });
  } catch (err) {
    console.error('Error listing password reset requests:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر جلب طلبات إعادة تعيين كلمة المرور') });
  }
});

// POST /api/users/password-reset-requests/:id/resolve (Admin)
// action = 'reset' (needs new_password) or 'dismiss'.
router.post('/password-reset-requests/:id/resolve', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { action = 'reset', new_password, notes } = req.body;

    const requestRow = await db.getAsync('SELECT * FROM password_reset_requests WHERE id = ?', [id]);
    if (!requestRow) {
      return res.status(404).json({ success: false, message: 'الطلب غير موجود' });
    }
    if (requestRow.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تمت معالجة هذا الطلب مسبقاً' });
    }

    if (action === 'dismiss') {
      await db.runAsync(
        "UPDATE password_reset_requests SET status = 'dismissed', resolved_at = CURRENT_TIMESTAMP, resolved_by = ?, admin_notes = ? WHERE id = ?",
        [req.user.id, notes || '', id]
      );
      return res.json({ success: true, message: 'تم تجاهل الطلب' });
    }

    const plainPassword = typeof new_password === 'string' ? new_password.trim() : '';
    if (plainPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' });
    }

    const passwordHash = await bcrypt.hash(plainPassword, 10);

    await db.runInTransaction(async (tx) => {
      await tx.runAsync(
        'UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?',
        [passwordHash, requestRow.user_id]
      );
      await tx.runAsync(
        "UPDATE password_reset_requests SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, resolved_by = ?, admin_notes = ? WHERE id = ?",
        [req.user.id, notes || '', id]
      );
    });

    res.json({ success: true, message: 'تم تعيين كلمة المرور الجديدة وإبطال جلسات الحساب القديمة' });
  } catch (err) {
    console.error('Error resolving password reset request:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر معالجة طلب إعادة تعيين كلمة المرور') });
  }
});

module.exports = router;

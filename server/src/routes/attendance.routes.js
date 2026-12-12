const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { db } = require('../config/db');
const { safeErrorMessage } = require('../utils/securityHelpers');
const { scanAbsences } = require('../utils/absence');
const { buildYearHolidays, importHolidaysForYear } = require('../utils/egyptHolidays');
const { resolveDayStatus, pendingCandidates, setDayDecision, tomorrowCandidates } = require('../utils/workday');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const {
  timeToMinutes,
  addDays,
  getCairoTimeData,
  diffMinutesBetween,
  getShiftContext,
  formatRemainingTimeAr,
  getAttendanceSettings,
  resolveEffectiveShift
} = require('../utils/shiftTime');
const { isValidRasterImageDataUrl } = require('../utils/securityHelpers');

const getLocalTimeData = getCairoTimeData;

// Helper to ensure employee record for a non-admin user (Admin is Project Owner / First Partner, NOT an employee)
async function getOrCreateEmployeeForUser(user) {
  if (!user || user.role === 'admin') return null;
  if (user.employee_id) {
    const emp = await db.getAsync('SELECT * FROM employees WHERE id = ?', [user.employee_id]);
    if (emp) return emp;
  }
  const existingByName = await db.getAsync('SELECT * FROM employees WHERE name = ?', [user.name]);
  if (existingByName) {
    await db.runAsync('UPDATE users SET employee_id = ? WHERE id = ?', [existingByName.id, user.id]);
    return existingByName;
  }
  try {
    const count = await db.getAsync('SELECT COUNT(*) as cnt FROM employees');
    const code = 'EMP-' + String((count?.cnt || 0) + 1).padStart(3, '0');
    const natId = 'NAT-' + user.id + '-' + Date.now().toString().slice(-6);
    const res = await db.runAsync(`
      INSERT INTO employees (code, name, national_id, phone, job_title, salary_type, basic_salary, allowed_leave_days, status)
      VALUES (?, ?, ?, ?, ?, 'fixed', 5000, 21, 'active')
    `, [code, user.name, natId, user.phone || '', user.job_title || (user.role === 'rep' ? 'مندوب مبيعات' : 'موظف')]);
    
    const newEmpId = res.lastID;
    await db.runAsync('UPDATE users SET employee_id = ? WHERE id = ?', [newEmpId, user.id]);
    return await db.getAsync('SELECT * FROM employees WHERE id = ?', [newEmpId]);
  } catch (err) {
    console.error('Error auto-creating employee for user:', err);
    return null;
  }
}

// -------------------------------------------------------------
// 1. GET /api/attendance/today: Status for current user today
// -------------------------------------------------------------
router.get('/today', verifyToken, async (req, res) => {
  try {
    const { dateStr, timeStr, fullIso } = getLocalTimeData();
    const userId = req.user.id;
    const userRole = req.user.role;

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);

    // Check if on approved leave today (Cairo calendar date)
    const activeLeave = await db.getAsync(`
      SELECT el.*, e.name as employee_name
      FROM employee_leaves el
      LEFT JOIN employees e ON el.employee_id = e.id
      WHERE (el.user_id = ? OR (el.employee_id IS NOT NULL AND el.employee_id = ?))
        AND el.status = 'approved'
        AND date(?) BETWEEN date(el.start_date) AND date(el.end_date)
    `, [userId, user?.employee_id || 0, dateStr]);

    // Fetch attendance settings & resolve user's effective shift
    const settings = await getAttendanceSettings(db);
    const { startTime: userStartTime, endTime: userEndTime } = resolveEffectiveShift(user, settings);
    settings.work_start_time = userStartTime;
    settings.work_end_time = userEndTime;

    const shiftCtx = getShiftContext({
      startTime: userStartTime,
      endTime: userEndTime,
      nowDateStr: dateStr,
      nowTimeStr: timeStr
    });

    // Fetch current shift's attendance record (check by user_id OR employee_id if linked)
    const empId = user?.employee_id || 0;
    let record = await db.getAsync(`
      SELECT * FROM employee_attendance 
      WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
        AND attendance_date = ?
      ORDER BY id DESC LIMIT 1
    `, [userId, empId, shiftCtx.shiftDate]);

    // If no record for computed shiftDate, check yesterday for an un-closed shift (e.g. long overtime past midnight/off-duty cutoff)
    const yesterdayStr = addDays(dateStr, -1);
    if (!record && shiftCtx.shiftDate !== yesterdayStr) {
      const openYesterday = await db.getAsync(`
        SELECT * FROM employee_attendance 
        WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
          AND attendance_date = ? AND clock_in IS NOT NULL AND clock_out IS NULL
        ORDER BY id DESC LIMIT 1
      `, [userId, empId, yesterdayStr]);
      if (openYesterday) {
        record = openYesterday;
      }
    }

    const effectiveShiftDate = record?.attendance_date || shiftCtx.shiftDate;

    // Active or pending overtime requests for this shift
    const activeOvertime = await db.getAsync(`
      SELECT * FROM overtime_requests
      WHERE (user_id = ? OR (user_id IN (SELECT id FROM users WHERE employee_id = ? AND employee_id IS NOT NULL)))
        AND request_date IN (?, ?) AND status = 'approved' AND is_used = 0
        AND datetime(?) <= datetime(expires_at)
      ORDER BY id DESC LIMIT 1
    `, [userId, empId, effectiveShiftDate, dateStr, fullIso]);

    const pendingOvertime = await db.getAsync(`
      SELECT * FROM overtime_requests
      WHERE (user_id = ? OR (user_id IN (SELECT id FROM users WHERE employee_id = ? AND employee_id IS NOT NULL)))
        AND request_date IN (?, ?) AND status = 'pending'
      ORDER BY id DESC LIMIT 1
    `, [userId, empId, effectiveShiftDate, dateStr]);

    let approvedClockOut = null;
    if (userRole !== 'admin' && record && record.clock_in && !record.clock_out) {
      approvedClockOut = await db.getAsync(`
        SELECT id, token, resolved_at FROM manager_action_requests
        WHERE user_id = ? AND action_type = 'clock_out' AND status = 'approved'
          AND token IS NOT NULL
          AND datetime(resolved_at, '+30 minutes') >= datetime('now')
        ORDER BY id DESC LIMIT 1
      `, [userId]);
    }

    let is_before_shift = userRole !== 'admin' && shiftCtx.isBeforeShift;
    let is_after_shift = userRole !== 'admin' && shiftCtx.isAfterShift;
    let shift_ended = userRole !== 'admin' && record && record.clock_in && !record.clock_out && shiftCtx.isAfterShift;

    // If holding an open record from an earlier date, evaluate shift end against that record's end timestamp
    if (record && record.clock_in && !record.clock_out && record.attendance_date !== shiftCtx.shiftDate) {
      const recEndDate = addDays(record.attendance_date, shiftCtx.isOvernight ? 1 : 0);
      const minsAfterRecEnd = diffMinutesBetween(recEndDate, `${userEndTime}:00`, dateStr, timeStr);
      is_before_shift = false;
      is_after_shift = userRole !== 'admin' && minsAfterRecEnd >= 0;
      shift_ended = userRole !== 'admin' && minsAfterRecEnd >= 0;
    }

    let is_locked = false;
    let lock_reason = null;

    if (userRole !== 'admin') {
      if (activeLeave) {
        is_locked = true;
        lock_reason = 'on_leave';
      } else if (settings.clock_out_lockout_enabled === '1' && record && record.clock_out) {
        is_locked = true;
        lock_reason = 'clocked_out';
      } else if ((!record || !record.clock_in) && is_after_shift) {
        // Shift has already ended and employee never clocked in for this shift: lock account and block attendance
        is_locked = true;
        lock_reason = 'shift_ended_no_attendance';
      }
    }

    // Requires attendance ONLY if not clocked in yet and shift has not ended
    const requires_morning_attendance = userRole !== 'admin' && (!record || !record.clock_in) && !activeLeave && !is_locked && !is_after_shift;

    // Shift ended check: clocked in, not clocked out, shift ended, no active approved overtime
    const requires_shift_end_action = shift_ended && !activeOvertime;

    let fingerprintCred = user?.fingerprint_credential || null;
    let facePhoto = user?.face_photo || null;

    if ((!fingerprintCred || !facePhoto) && user?.employee_id) {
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

    const bioRows = await db.allAsync(`
      SELECT credential_id FROM user_biometrics 
      WHERE user_id = ? OR (user_id IN (SELECT id FROM users WHERE employee_id = ? AND employee_id IS NOT NULL))
    `, [userId, user?.employee_id || 0]);

    const credentialIds = bioRows.map(r => r.credential_id);
    if (fingerprintCred && !credentialIds.includes(fingerprintCred)) {
      credentialIds.push(fingerprintCred);
    }

    res.json({
      success: true,
      current_date: dateStr,
      current_time: timeStr,
      settings,
      record: record || null,
      is_locked,
      lock_reason,
      active_leave: activeLeave || null,
      is_before_shift,
      is_after_shift,
      requires_morning_attendance,
      shift_ended,
      requires_shift_end_action,
      active_overtime: activeOvertime || null,
      pending_overtime: pendingOvertime || null,
      requires_clock_out_approval: userRole !== 'admin',
      approved_clock_out_token: approvedClockOut?.token || null,
      user_biometrics: {
        has_face: !!facePhoto,
        has_fingerprint: !!(fingerprintCred || credentialIds.length > 0),
        face_photo: facePhoto || null,
        fingerprint_credential: fingerprintCred || null,
        credential_ids: credentialIds
      }
    });
  } catch (err) {
    console.error('Error fetching today attendance:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات الحضور: ' + err.message });
  }
});

// -------------------------------------------------------------
// 2. POST /api/attendance/clock-in: Biometric / Camera Clock In
// -------------------------------------------------------------
router.post('/clock-in', verifyToken, async (req, res) => {
  try {
    const { dateStr, timeStr, fullIso } = getLocalTimeData();
    const userId = req.user.id;
    const { method = 'fingerprint_photo', photo: rawPhoto = null, clock_in_photo = null, latitude = null, longitude = null, notes = '', credential = null } = req.body;
    const photo = rawPhoto || clock_in_photo;

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    if (!isValidRasterImageDataUrl(photo, { allowEmpty: user.role === 'admin' })) {
      return res.status(400).json({
        success: false,
        message: 'صورة شخصية حية بصيغة صالحة (PNG/JPEG/WEBP وبحد أقصى 5MB) مطلوبة لتأكيد الحضور.'
      });
    }

    if (user.role !== 'admin' && user.fingerprint_credential) {
      const enrolledRow = credential ? await db.getAsync(
        `SELECT id FROM user_biometrics WHERE credential_id = ? AND (user_id = ? OR user_id IN (SELECT id FROM users WHERE employee_id = ? AND employee_id IS NOT NULL))`,
        [credential, userId, user.employee_id || 0]
      ) : null;
      if (!credential || (user.fingerprint_credential !== credential && !enrolledRow)) {
        return res.status(403).json({
          success: false,
          message: 'بصمة الجهاز غير مطابقة للبصمة المسجلة لهذا الحساب.'
        });
      }
    } else if (credential && !user.fingerprint_credential) {
      await db.runAsync('UPDATE users SET fingerprint_credential = ? WHERE id = ?', [credential, userId]);
      try {
        await db.runAsync(`
          INSERT INTO user_biometrics (user_id, credential_id, public_key, biometric_type, device_name)
          VALUES (?, ?, '', 'platform', 'تسجيل حضور أولي')
          ON CONFLICT(credential_id) DO NOTHING
        `, [userId, credential]);
      } catch (e) {}
    }

    // Check if on approved leave today
    const activeLeave = await db.getAsync(`
      SELECT * FROM employee_leaves 
      WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
        AND status = 'approved'
        AND ? BETWEEN date(start_date) AND date(end_date)
    `, [userId, user.employee_id || 0, dateStr]);

    if (activeLeave && user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        is_locked: true,
        lock_reason: 'on_leave',
        message: 'لا يمكن تسجيل الحضور لوجود إجازة رسمية معتمدة من الإدارة لهذا اليوم!'
      });
    }

    // Ensure employee profile
    const emp = await getOrCreateEmployeeForUser(user);
    const resolvedEmpId = user.employee_id || emp?.id || 0;

    // Get shift settings & resolve effective shift
    const settings = await getAttendanceSettings(db);
    const { startTime: effectiveStartTime, endTime: effectiveEndTime } = resolveEffectiveShift(user, settings);

    const shiftCtx = getShiftContext({
      startTime: effectiveStartTime,
      endTime: effectiveEndTime,
      nowDateStr: dateStr,
      nowTimeStr: timeStr
    });
    const targetShiftDate = shiftCtx.shiftDate;

    // Check if already clocked in for this shift (by user_id OR linked employee_id)
    const existing = await db.getAsync(`
      SELECT * FROM employee_attendance 
      WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
        AND attendance_date = ?
      ORDER BY id DESC LIMIT 1
    `, [userId, resolvedEmpId, targetShiftDate]);

    if (existing && existing.clock_in) {
      return res.status(400).json({
        success: false,
        already_clocked_in: true,
        message: `تم تسجيل الحضور مسبقاً لهذا الدوام في تمام الساعة ${existing.clock_in.includes(' ') ? existing.clock_in.split(' ')[1] : existing.clock_in}`
      });
    }

    const graceMins = parseInt(settings.late_grace_minutes, 10) || 15;

    let lateMinutes = 0;
    let lateDeductionAmount = 0;
    let status = 'present';

    // A day announced as a holiday accepts no attendance at all.
    const clockInDayStatus = await resolveDayStatus(db, getCairoTimeData().dateStr);
    if (clockInDayStatus.status === 'holiday' && user.role !== 'admin') {
      return res.status(400).json({
        success: false,
        holiday_blocked: true,
        message: `اليوم إجازة (${clockInDayStatus.name || 'إجازة معلنة من الإدارة'}) — لا يمكن تسجيل الحضور.`
      });
    }

    // Strict Enforcement: Block early clock-in before official shift start time
    if (user.role !== 'admin' && shiftCtx.isBeforeShift) {
      const remainingStr = formatRemainingTimeAr(shiftCtx.minutesUntilStart);

      return res.status(400).json({
        success: false,
        early_clockin_blocked: true,
        effective_start_time: effectiveStartTime,
        current_time: timeStr,
        message: `لا يمكن تسجيل الحضور قبل بدء موعد الدوام الرسمي المحدد لك في تمام الساعة (${effectiveStartTime}). يرجى المحاولة بعد ${remainingStr} عند حلول موعد العمل.`
      });
    }

    // Strict Enforcement 2: Block clock-in after official shift end time
    if (user.role !== 'admin' && shiftCtx.isAfterShift) {
      return res.status(400).json({
        success: false,
        shift_ended_blocked: true,
        effective_end_time: effectiveEndTime,
        current_time: timeStr,
        message: `انتهى وقت الدوام الرسمي لهذه الوردية في تمام الساعة (${effectiveEndTime}). لا يمكن تسجيل الحضور بعد انتهاء مواعيد العمل الرسمية.`
      });
    }

    if (shiftCtx.minutesSinceStart > graceMins) {
      lateMinutes = shiftCtx.minutesSinceStart;
      status = 'late';

      const basicSalary = Number(emp?.basic_salary || 0);
      const shiftHours = shiftCtx.shiftHours || 8;
      
      let hourlyRate = basicSalary > 0 ? (basicSalary / 30) / shiftHours : 35;
      const multiplier = parseFloat(settings.late_hourly_rate_multiplier) || 1.0;
      lateDeductionAmount = Math.round((lateMinutes / 60) * hourlyRate * multiplier * 100) / 100;

      if (emp && lateDeductionAmount > 0) {
        try {
          const dedIns = await db.runAsync(`
            INSERT INTO employee_deductions (
              employee_id, deduction_date, deduction_type, days_deducted, amount, reason, notes
            ) VALUES (?, ?, 'late_arrival', ?, ?, ?, ?)
          `, [
            emp.id,
            targetShiftDate,
            Math.round((lateMinutes / (shiftHours * 60)) * 100) / 100,
            lateDeductionAmount,
            `خصم تأخير عن الحضور (${lateMinutes} دقيقة) - موعد الحضور الرسمي ${effectiveStartTime}`,
            `تسجيل حضور بيومتري الساعة ${timeStr} بتأخير ${lateMinutes} دقيقة`
          ]);
          const createdDed = await db.getAsync('SELECT * FROM employee_deductions WHERE id = ?', [dedIns.lastID]);
          const io = req.app.get('io');
          if (io && createdDed) {
            io.emit('employee-deduction-added', {
              employee_id: emp.id,
              employee_name: emp.name,
              user_ids: [userId],
              deduction: createdDed
            });
          }
        } catch (e) {
          console.error('Error auto-inserting late deduction:', e);
        }
      }
    }

    let attRecordId;
    if (existing) {
      await db.runAsync(`
        UPDATE employee_attendance SET
          clock_in = ?,
          clock_in_method = ?,
          clock_in_photo = ?,
          clock_in_lat = ?,
          clock_in_lng = ?,
          late_minutes = ?,
          late_deduction_amount = ?,
          status = ?,
          notes = ?
        WHERE id = ?
      `, [fullIso, method, photo, latitude, longitude, lateMinutes, lateDeductionAmount, status, notes, existing.id]);
      attRecordId = existing.id;
    } else {
      const insRes = await db.runAsync(`
        INSERT INTO employee_attendance (
          employee_id, user_id, attendance_date, clock_in, clock_in_method, 
          clock_in_photo, clock_in_lat, clock_in_lng, late_minutes, late_deduction_amount, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        emp?.id || null,
        userId,
        targetShiftDate,
        fullIso,
        method,
        photo,
        latitude,
        longitude,
        lateMinutes,
        lateDeductionAmount,
        status,
        notes
      ]);
      attRecordId = insRes.lastID;
    }

    const updatedRecord = await db.getAsync('SELECT * FROM employee_attendance WHERE id = ?', [attRecordId]);

    const io = req.app.get('io');
    if (io) {
      io.emit('attendance_updated', {
        type: 'clock_in',
        user_id: user.id,
        employee_id: resolvedEmpId || null,
        rep_id: user.id,
        role: user.role,
        user_name: user.name,
        time: timeStr,
        status,
        lateMinutes,
        lateDeductionAmount
      });
    }

    res.json({
      success: true,
      message: lateMinutes > 0 
        ? `تم تسجيل الحضور بنجاح في تمام الساعة ${timeStr}. (تم احتساب تأخير ${lateMinutes} دقيقة وخصم ${lateDeductionAmount} ج.م)`
        : `تم تسجيل الحضور بنجاح في تمام الساعة ${timeStr}. يوم عمل موفق!`,
      record: updatedRecord,
      late_minutes: lateMinutes,
      late_deduction_amount: lateDeductionAmount,
      is_locked: false
    });
  } catch (err) {
    console.error('Error clocking in:', err);
    res.status(500).json({ success: false, message: 'خطأ أثناء تسجيل الحضور: ' + err.message });
  }
});

// -------------------------------------------------------------
// 3. POST /api/attendance/clock-out: Biometric / Camera Clock Out
// -------------------------------------------------------------
router.post('/clock-out', verifyToken, async (req, res) => {
  try {
    const { dateStr, timeStr, fullIso } = getLocalTimeData();
    const userId = req.user.id;
    const { method = 'fingerprint_photo', photo: rawPhoto = null, clock_out_photo = null, latitude = null, longitude = null, notes = '', credential = null } = req.body;
    const photo = rawPhoto || clock_out_photo;

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    if (!isValidRasterImageDataUrl(photo, { allowEmpty: user.role === 'admin' })) {
      return res.status(400).json({
        success: false,
        message: 'صورة شخصية حية بصيغة صالحة (PNG/JPEG/WEBP وبحد أقصى 5MB) مطلوبة لتأكيد الانصراف.'
      });
    }

    if (user.role !== 'admin' && user.fingerprint_credential) {
      const enrolledRow = credential ? await db.getAsync(
        `SELECT id FROM user_biometrics WHERE credential_id = ? AND (user_id = ? OR user_id IN (SELECT id FROM users WHERE employee_id = ? AND employee_id IS NOT NULL))`,
        [credential, userId, user.employee_id || 0]
      ) : null;
      if (!credential || (user.fingerprint_credential !== credential && !enrolledRow)) {
        return res.status(403).json({
          success: false,
          message: 'بصمة الجهاز غير مطابقة للبصمة المسجلة لهذا الحساب.'
        });
      }
    } else if (credential && !user.fingerprint_credential) {
      await db.runAsync('UPDATE users SET fingerprint_credential = ? WHERE id = ?', [credential, userId]);
      try {
        await db.runAsync(`
          INSERT INTO user_biometrics (user_id, credential_id, public_key, biometric_type, device_name)
          VALUES (?, ?, '', 'platform', 'تسجيل انصراف أولي')
          ON CONFLICT(credential_id) DO NOTHING
        `, [userId, credential]);
      } catch (e) {}
    }

    const emp = await getOrCreateEmployeeForUser(user);
    const resolvedEmpId = user.employee_id || emp?.id || 0;

    // Fetch shift settings & resolve effective shift
    const settings = await getAttendanceSettings(db);
    const { startTime: effectiveStartTime, endTime: effectiveEndTime } = resolveEffectiveShift(user, settings);
    const shiftCtx = getShiftContext({
      startTime: effectiveStartTime,
      endTime: effectiveEndTime,
      nowDateStr: dateStr,
      nowTimeStr: timeStr
    });

    let existing = await db.getAsync(`
      SELECT * FROM employee_attendance 
      WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
        AND attendance_date = ?
      ORDER BY id DESC LIMIT 1
    `, [userId, resolvedEmpId, shiftCtx.shiftDate]);

    // Fallback: if no record on computed shiftDate (or already closed), check open un-clocked-out shift from yesterday
    if (!existing) {
      const yesterdayStr = addDays(dateStr, -1);
      existing = await db.getAsync(`
        SELECT * FROM employee_attendance 
        WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
          AND attendance_date = ? AND clock_in IS NOT NULL AND clock_out IS NULL
        ORDER BY id DESC LIMIT 1
      `, [userId, resolvedEmpId, yesterdayStr]);
    }

    if (!existing || !existing.clock_in) {
      return res.status(400).json({
        success: false,
        message: 'يجب تسجيل الحضور أولاً قبل أن تتمكن من تسجيل الانصراف!'
      });
    }

    if (existing.clock_out) {
      return res.status(400).json({
        success: false,
        message: `تم تسجيل الانصراف مسبقاً في تمام الساعة ${existing.clock_out.includes(' ') ? existing.clock_out.split(' ')[1] : existing.clock_out}`
      });
    }

    // Require explicit Manager Approval before ANY non-admin employee can clock out (even at/after shift end)
    if (user.role !== 'admin') {
      const actionToken = req.headers['x-action-token'] || req.body?.action_token || req.query?.action_token;
      let approvedClockOutReq = null;
      if (actionToken && typeof actionToken === 'string') {
        approvedClockOutReq = await db.getAsync(
          `SELECT * FROM manager_action_requests
           WHERE token = ? AND user_id = ? AND action_type = 'clock_out' AND status = 'approved' AND consumed_at IS NULL
             AND datetime(resolved_at, '+30 minutes') >= datetime('now')
           ORDER BY id DESC LIMIT 1`,
          [actionToken.trim(), userId]
        );
      }
      if (!approvedClockOutReq) {
        return res.status(403).json({
          success: false,
          require_manager_approval: true,
          message: 'يتطلب تسجيل الانصراف موافقة مسبقة من المدير العام أولاً، حتى في موعد الانصراف الرسمي.'
        });
      }
      const consumedClockOut = await db.runAsync(
        `UPDATE manager_action_requests SET status = 'used', consumed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'approved' AND consumed_at IS NULL`,
        [approvedClockOutReq.id]
      );
      if ((consumedClockOut?.changes || 0) !== 1) {
        return res.status(403).json({
          success: false,
          require_manager_approval: true,
          message: 'تم استخدام إذن الانصراف مسبقاً، يرجى طلب موافقة جديدة.'
        });
      }
    }

    // Calculate overtime accurately across midnight using shift's actual end date
    const recordEndDate = addDays(existing.attendance_date, shiftCtx.isOvernight ? 1 : 0);
    const minsAfterEnd = diffMinutesBetween(recordEndDate, `${effectiveEndTime}:00`, dateStr, timeStr);

    let overtimeMinutes = 0;
    let overtimeBonusAmount = 0;
    let finalClockOut = fullIso;
    let finalNotes = notes ? notes.trim() : '';

    let approvedOvertime = null;

    if (minsAfterEnd > 0) {
      // Check if employee has an active approved overtime request from the manager
      approvedOvertime = await db.getAsync(`
        SELECT * FROM overtime_requests
        WHERE (user_id = ? OR (user_id IN (SELECT id FROM users WHERE employee_id = ? AND employee_id IS NOT NULL)))
          AND request_date IN (?, ?) AND status = 'approved' AND is_used = 0
          AND datetime(?) <= datetime(expires_at)
        ORDER BY id DESC LIMIT 1
      `, [userId, resolvedEmpId, existing.attendance_date, dateStr, fullIso]);

      if (approvedOvertime) {
        // Manager approved overtime!
        const maxApprovedMins = Math.round((Number(approvedOvertime.approved_hours) || 1) * 60);
        overtimeMinutes = Math.min(minsAfterEnd, maxApprovedMins);

        const basicSalary = Number(emp?.basic_salary || 0);
        const shiftHours = shiftCtx.shiftHours || 8;
        
        let hourlyRate = basicSalary > 0 ? (basicSalary / 30) / shiftHours : 35;
        const multiplier = parseFloat(settings.overtime_hourly_multiplier) || 1.5;
        overtimeBonusAmount = Math.round((overtimeMinutes / 60) * hourlyRate * multiplier * 100) / 100;

        finalNotes += (finalNotes ? ' | ' : '') + `وقت إضافي معتمد من المدير (${approvedOvertime.approved_hours} س) - احتساب ${overtimeMinutes} دقيقة إضافي (${overtimeBonusAmount} ج.م)`;

        if (emp && overtimeBonusAmount > 0) {
          try {
            await db.runAsync(`
              INSERT INTO employee_commissions (
                employee_id, user_id, transaction_type, reference_id, reference_number,
                customer_name, transaction_amount, commission_rate, commission_amount, notes
              ) VALUES (?, ?, 'overtime', ?, ?, 'مكافأة عمل إضافي معتمد', ?, ?, ?, ?)
            `, [
              emp.id,
              userId,
              existing.id,
              `OT-${existing.attendance_date}`,
              overtimeMinutes,
              multiplier,
              overtimeBonusAmount,
              `عمل إضافي معتمد ${overtimeMinutes} دقيقة بعد نهاية الدوام ${effectiveEndTime}`
            ]);
          } catch (e) {
            console.error('Error auto-inserting overtime commission:', e);
          }
        }

        // Mark overtime request as used
        try {
          await db.runAsync(`
            UPDATE overtime_requests 
            SET is_used = 1 
            WHERE id = ?
          `, [approvedOvertime.id]);
        } catch (e) {}

      } else {
        // NO approved overtime from manager: capped at official shift end date+time
        overtimeMinutes = 0;
        overtimeBonusAmount = 0;
        finalClockOut = `${recordEndDate} ${effectiveEndTime}:00`;
        finalNotes += (finalNotes ? ' | ' : '') + `تم اعتماد وقت الانصراف في موعد نهاية الدوام الرسمي (${effectiveEndTime}) لعدم وجود موافقة وقت إضافي معتمدة من المدير (وقت النقر الفعلي: ${timeStr})`;
      }
    } else {
      // Clocked out before or exactly at shift end
      overtimeMinutes = 0;
      overtimeBonusAmount = 0;
      finalClockOut = fullIso;
    }

    // Update attendance record with departure & ensure employee_id is bound
    await db.runAsync(`
      UPDATE employee_attendance SET
        employee_id = COALESCE(employee_id, ?),
        clock_out = ?,
        clock_out_method = ?,
        clock_out_photo = ?,
        clock_out_lat = ?,
        clock_out_lng = ?,
        overtime_minutes = ?,
        overtime_bonus_amount = ?,
        status = 'departed',
        notes = COALESCE(notes, '') || ' ' || ?
      WHERE id = ?
    `, [resolvedEmpId || null, finalClockOut, method, photo, latitude, longitude, overtimeMinutes, overtimeBonusAmount, finalNotes, existing.id]);

    // Mark any approved overtime requests for this shift as used
    try {
      await db.runAsync(`
        UPDATE overtime_requests 
        SET is_used = 1 
        WHERE user_id = ? AND request_date IN (?, ?)
      `, [userId, existing.attendance_date, dateStr]);
    } catch (e) {}

    const updatedRecord = await db.getAsync('SELECT * FROM employee_attendance WHERE id = ?', [existing.id]);

    const shouldLock = user.role !== 'admin' && settings.clock_out_lockout_enabled === '1';

    const io = req.app.get('io');
    if (io) {
      io.emit('attendance_updated', {
        type: 'clock_out',
        user_id: user.id,
        employee_id: resolvedEmpId || null,
        rep_id: user.id,
        role: user.role,
        user_name: user.name,
        time: timeStr,
        overtimeMinutes,
        overtimeBonusAmount,
        is_clocked_out: 1
      });
    }

    const returnMsg = (minsAfterEnd > 0 && !approvedOvertime)
      ? `تم تسجيل الانصراف بنجاح. نظراً لعدم وجود إذن وقت إضافي معتمد من المدير، تم احتساب انصرافك في موعد نهاية الدوام الرسمي (${effectiveEndTime}) دون احتساب أي وقت زيادة.`
      : (overtimeMinutes > 0)
      ? `تم تسجيل الانصراف بنجاح مع احتساب ${overtimeMinutes} دقيقة وقت إضافي معتمد (${overtimeBonusAmount} ج.م). تم إلغاء تنشيط الحساب حتى بدء الدوام التالي.`
      : `تم تسجيل الانصراف بنجاح في تمام الساعة ${timeStr}. تم إلغاء تنشيط الحساب حتى بدء الدوام التالي. نراك على خير!`;

    res.json({
      success: true,
      message: returnMsg,
      record: updatedRecord,
      effective_clock_out: finalClockOut,
      has_approved_overtime: !!approvedOvertime,
      overtime_minutes: overtimeMinutes,
      overtime_bonus_amount: overtimeBonusAmount,
      is_locked: shouldLock,
      lock_reason: shouldLock ? 'clocked_out' : null
    });
  } catch (err) {
    console.error('Error clocking out:', err);
    res.status(500).json({ success: false, message: 'خطأ أثناء تسجيل الانصراف: ' + err.message });
  }
});

// -------------------------------------------------------------
// 4. GET /api/attendance/my-history: Personal attendance history
// -------------------------------------------------------------
router.get('/my-history', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { month, from_date, to_date } = req.query;
    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    const empId = user?.employee_id || 0;

    let query = `
      SELECT ea.*, u.name as user_name, u.role as user_role
      FROM employee_attendance ea
      JOIN users u ON ea.user_id = u.id
      WHERE (ea.user_id = ? OR (ea.employee_id IS NOT NULL AND ea.employee_id = ?))
    `;
    const params = [userId, empId];

    if (month) {
      query += ` AND strftime('%Y-%m', ea.attendance_date) = ?`;
      params.push(month);
    } else if (from_date && to_date) {
      query += ` AND ea.attendance_date BETWEEN ? AND ?`;
      params.push(from_date, to_date);
    }

    query += ` ORDER BY ea.attendance_date DESC, ea.id DESC LIMIT 60`;

    const rawRecords = await db.allAsync(query, params);

    const records = rawRecords.map(r => {
      let workingHours = null;
      if (r.clock_in && r.clock_out) {
        try {
          const inTime = new Date(r.clock_in.includes('T') ? r.clock_in : r.clock_in.replace(' ', 'T')).getTime();
          const outTime = new Date(r.clock_out.includes('T') ? r.clock_out : r.clock_out.replace(' ', 'T')).getTime();
          if (!isNaN(inTime) && !isNaN(outTime) && outTime > inTime) {
            workingHours = ((outTime - inTime) / (1000 * 60 * 60)).toFixed(1);
          }
        } catch (e) {}
      }
      return {
        ...r,
        working_hours: workingHours
      };
    });

    const totalLateMinutes = records.reduce((sum, r) => sum + (Number(r.late_minutes) || 0), 0);
    const totalLateDeductions = records.reduce((sum, r) => sum + (Number(r.late_deduction_amount) || 0), 0);
    const totalOvertimeMinutes = records.reduce((sum, r) => sum + (Number(r.overtime_minutes) || 0), 0);
    const totalOvertimeBonuses = records.reduce((sum, r) => sum + (Number(r.overtime_bonus_amount) || 0), 0);

    res.json({
      success: true,
      records,
      totals: {
        count: records.length,
        total_late_minutes: totalLateMinutes,
        total_late_deductions: totalLateDeductions,
        total_overtime_minutes: totalOvertimeMinutes,
        total_overtime_bonuses: totalOvertimeBonuses
      }
    });
  } catch (err) {
    console.error('Error fetching my attendance history:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل الحضور: ' + err.message });
  }
});

// -------------------------------------------------------------
// 5. GET /api/attendance/all: Admin view for all employees
// -------------------------------------------------------------
router.get('/all', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { date, month, from_date, to_date, employee_id, status } = req.query;
    const { dateStr } = getLocalTimeData();

    let query = `
      SELECT ea.*, 
             u.name as user_name, 
             u.username as user_username, 
             u.role as user_role,
             e.name as employee_name,
             e.code as employee_code,
             e.job_title as employee_job_title
      FROM employee_attendance ea
      JOIN users u ON ea.user_id = u.id
      LEFT JOIN employees e ON ea.employee_id = e.id
      WHERE 1=1
    `;
    const params = [];

    if (date) {
      query += ` AND ea.attendance_date = ?`;
      params.push(date);
    } else if (month) {
      query += ` AND strftime('%Y-%m', ea.attendance_date) = ?`;
      params.push(month);
    } else if (from_date && to_date) {
      query += ` AND ea.attendance_date BETWEEN ? AND ?`;
      params.push(from_date, to_date);
    } else {
      query += ` AND ea.attendance_date = ?`;
      params.push(dateStr);
    }

    if (employee_id) {
      query += ` AND ea.employee_id = ?`;
      params.push(employee_id);
    }

    if (status) {
      query += ` AND ea.status = ?`;
      params.push(status);
    }

    query += ` ORDER BY ea.attendance_date DESC, ea.id DESC`;

    const records = await db.allAsync(query, params);

    const totalRecords = records.length;
    const presentCount = records.filter(r => r.status === 'present').length;
    const lateCount = records.filter(r => r.status === 'late' || Number(r.late_minutes) > 0).length;
    const departedCount = records.filter(r => r.status === 'departed' || r.clock_out !== null).length;
    const totalLateMinutes = records.reduce((sum, r) => sum + (Number(r.late_minutes) || 0), 0);
    const totalLateDeductions = records.reduce((sum, r) => sum + (Number(r.late_deduction_amount) || 0), 0);
    const totalOvertimeMinutes = records.reduce((sum, r) => sum + (Number(r.overtime_minutes) || 0), 0);
    const totalOvertimeBonuses = records.reduce((sum, r) => sum + (Number(r.overtime_bonus_amount) || 0), 0);

    res.json({
      success: true,
      date_filtered: date || dateStr,
      records,
      stats: {
        total_records: totalRecords,
        present_count: presentCount,
        late_count: lateCount,
        departed_count: departedCount,
        total_late_minutes: totalLateMinutes,
        total_late_deductions: totalLateDeductions,
        total_overtime_minutes: totalOvertimeMinutes,
        total_overtime_bonuses: totalOvertimeBonuses
      }
    });
  } catch (err) {
    console.error('Error fetching all attendance:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب سجلات الحضور: ' + err.message });
  }
});

// -------------------------------------------------------------
// 5.1 DELETE /api/attendance/:id: Admin cancels/deletes an attendance record & linked late deduction
// -------------------------------------------------------------
router.delete('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const record = await db.getAsync('SELECT * FROM employee_attendance WHERE id = ?', [id]);
    if (!record) {
      return res.status(404).json({ success: false, message: 'سجل الحضور غير موجود' });
    }

    let removedDeductions = 0;
    if (record.employee_id) {
      const dedRes = await db.runAsync(
        `DELETE FROM employee_deductions
         WHERE employee_id = ? AND deduction_date = ? AND deduction_type = 'late_arrival'`,
        [record.employee_id, record.attendance_date]
      );
      removedDeductions = dedRes.changes || 0;
    }

    try {
      await db.runAsync(
        `DELETE FROM employee_commissions WHERE transaction_type = 'overtime' AND reference_id = ?`,
        [record.id]
      );
    } catch (e) {}

    await db.runAsync('DELETE FROM employee_attendance WHERE id = ?', [id]);

    const io = req.app.get('io');
    if (io) {
      io.emit('attendance_updated', { action: 'deleted', id: Number(id), user_id: record.user_id });
      io.emit('employee-deduction-seen', { employee_id: record.employee_id, user_id: record.user_id });
    }

    res.json({
      success: true,
      message: removedDeductions > 0
        ? `تم إلغاء سجل الحضور وحذف خصم التأخير المرتبط به (${removedDeductions}) بنجاح`
        : 'تم إلغاء سجل الحضور بنجاح'
    });
  } catch (err) {
    console.error('Error deleting attendance record:', err);
    res.status(500).json({ success: false, message: 'خطأ في إلغاء سجل الحضور: ' + err.message });
  }
});

// -------------------------------------------------------------
// 6. Settings Endpoints (Admin)
// -------------------------------------------------------------
router.get('/settings', verifyToken, requireAdmin, async (req, res) => {
  try {
    const settings = await getAttendanceSettings(db);
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب إعدادات الدوام: ' + err.message });
  }
});

router.post('/settings', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { 
      work_start_time, 
      work_end_time, 
      late_grace_minutes, 
      late_hourly_rate_multiplier, 
      overtime_hourly_multiplier, 
      clock_out_lockout_enabled,
      apply_to_all_users = true
    } = req.body;

    const finalStart = String(work_start_time || '09:00').trim();
    const finalEnd = String(work_end_time || '17:00').trim();
    if (finalStart === finalEnd) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكن أن يكون موعد الحضور مطابقاً تماماً لموعد الانصراف'
      });
    }

    const entries = [
      { key: 'work_start_time', value: finalStart },
      { key: 'work_end_time', value: finalEnd },
      { key: 'late_grace_minutes', value: String(late_grace_minutes ?? '15') },
      { key: 'late_hourly_rate_multiplier', value: String(late_hourly_rate_multiplier || '1.0') },
      { key: 'overtime_hourly_multiplier', value: String(overtime_hourly_multiplier || '1.5') },
      { key: 'clock_out_lockout_enabled', value: clock_out_lockout_enabled ? '1' : '0' }
    ];

    for (const item of entries) {
      await db.runAsync(`
        INSERT INTO system_settings (key, value, updated_at) 
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
      `, [item.key, item.value]);
    }

    if (apply_to_all_users !== false) {
      await db.runAsync(
        'UPDATE users SET work_start_time = ?, work_end_time = ?',
        [finalStart, finalEnd]
      );
    }

    res.json({
      success: true,
      message: apply_to_all_users !== false
        ? 'تم تحديث إعدادات مواعيد العمل وتطبيقها على جميع الموظفين بنجاح'
        : 'تم تحديث إعدادات مواعيد العمل الافتراضية للشركة بنجاح'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في حفظ الإعدادات: ' + err.message });
  }
});

// -------------------------------------------------------------
// 7. WebAuthn Biometric Registration & Challenge
// -------------------------------------------------------------
router.post('/biometrics/challenge', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const challenge = crypto.randomBytes(32).toString('base64url');
    const purpose = req.body?.purpose === 'register' ? 'register' : 'auth';

    await db.runAsync(
      `INSERT INTO webauthn_challenges (user_id, challenge, purpose, expires_at)
       VALUES (?, ?, ?, datetime('now', '+5 minutes'))`,
      [userId, challenge, purpose]
    );

    const existing = await db.allAsync('SELECT credential_id, biometric_type, device_name, created_at FROM user_biometrics WHERE user_id = ?', [userId]);

    res.json({
      success: true,
      challenge,
      user: {
        id: Buffer.from(String(userId)).toString('base64url'),
        name: req.user.username,
        displayName: req.user.name
      },
      registered_credentials: existing
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تجهيز تحدي البصمة: ' + err.message });
  }
});

router.post('/biometrics/register', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { credential_id, public_key = '', biometric_type = 'platform', device_name = 'جهاز المستخدم', face_photo = null } = req.body;

    if (!credential_id && !face_photo) {
      return res.status(400).json({ success: false, message: 'معرف البصمة أو صورة الوجه مطلوبة' });
    }
    if (face_photo && !isValidRasterImageDataUrl(face_photo)) {
      return res.status(400).json({ success: false, message: 'صيغة صورة الوجه غير صالحة أو تتجاوز الحد المسموح (PNG/JPEG/WEBP حتى 5MB)' });
    }

    const currentUser = await db.getAsync('SELECT role, employee_id, fingerprint_credential, face_photo FROM users WHERE id = ?', [userId]);
    const isAdmin = currentUser?.role === 'admin' || req.user.role === 'admin';

    if (!isAdmin && credential_id && currentUser?.fingerprint_credential && currentUser.fingerprint_credential !== credential_id) {
      return res.status(403).json({
        success: false,
        message: 'لا يمكن استبدال بصمة الجهاز المسجلة مسبقاً إلا من خلال الإدارة'
      });
    }
    if (!isAdmin && face_photo && currentUser?.face_photo) {
      return res.status(403).json({
        success: false,
        message: 'بصمة الوجه مسجلة مسبقاً، يرجى مراجعة المدير لتحديثها'
      });
    }

    if (credential_id) {
      await db.runAsync(`
        INSERT INTO user_biometrics (user_id, credential_id, public_key, biometric_type, device_name)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(credential_id) DO UPDATE SET device_name = excluded.device_name
      `, [userId, credential_id, public_key, biometric_type, device_name]);

      await db.runAsync('UPDATE users SET fingerprint_credential = ? WHERE id = ?', [credential_id, userId]);
    }

    if (face_photo) {
      await db.runAsync('UPDATE users SET face_photo = ? WHERE id = ?', [face_photo, userId]);
    }

    if (isAdmin && currentUser?.employee_id) {
      if (credential_id) {
        await db.runAsync('UPDATE users SET fingerprint_credential = ? WHERE employee_id = ?', [credential_id, currentUser.employee_id]);
      }
      if (face_photo) {
        await db.runAsync('UPDATE users SET face_photo = ? WHERE employee_id = ?', [face_photo, currentUser.employee_id]);
      }
    }

    res.json({
      success: true,
      message: 'تم تفعيل وحفظ البصمة البيومترية بنجاح على هذا الجهاز!'
    });
  } catch (err) {
    console.error('Error saving biometrics:', err);
    res.status(500).json({ success: false, message: 'خطأ في تسجيل البصمة: ' + err.message });
  }
});

// Register or Update Face Photo directly by the user from their phone (first-time self-enroll or admin only overwrite)
router.post('/biometrics/register-face', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { photo } = req.body;

    if (!isValidRasterImageDataUrl(photo, { allowEmpty: false })) {
      return res.status(400).json({ success: false, message: 'صورة الوجه المباشرة مطلوبة بصيغة صحيحة (PNG/JPEG/WEBP حتى 5MB)' });
    }

    const u = await db.getAsync('SELECT role, employee_id, face_photo FROM users WHERE id = ?', [userId]);
    if (req.user.role !== 'admin' && u?.face_photo) {
      return res.status(403).json({
        success: false,
        message: 'صورة الوجه مسجلة مسبقاً، يتطلب تغييرها تدخل المدير'
      });
    }

    await db.runAsync('UPDATE users SET face_photo = ? WHERE id = ?', [photo, userId]);

    if (req.user.role === 'admin' && u?.employee_id) {
      await db.runAsync('UPDATE users SET face_photo = ? WHERE employee_id = ?', [photo, u.employee_id]);
    }

    res.json({
      success: true,
      message: 'تم حفظ وتحديث بصمة الوجه المعتمدة بنجاح لهذا الحساب!',
      face_photo: photo
    });
  } catch (err) {
    console.error('Error registering face photo:', err);
    res.status(500).json({ success: false, message: 'خطأ في تسجيل بصمة الوجه: ' + err.message });
  }
});

// -------------------------------------------------------------
// 8. Overtime Requests Workflow (طلبات الوقت الإضافي)
// -------------------------------------------------------------

// Submit overtime request (Employee)
router.post('/overtime-requests', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { reason = '' } = req.body;
    const { dateStr, timeStr } = getLocalTimeData();

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    if (!user) return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });

    const settings = await getAttendanceSettings(db);
    const { startTime, endTime } = resolveEffectiveShift(user, settings);
    const shiftCtx = getShiftContext({ startTime, endTime, nowDateStr: dateStr, nowTimeStr: timeStr });
    const reqShiftDate = shiftCtx.shiftDate;

    // Check if user has an active overtime or pending request
    const existingPending = await db.getAsync(`
      SELECT * FROM overtime_requests 
      WHERE user_id = ? AND request_date IN (?, ?) AND status = 'pending'
    `, [userId, reqShiftDate, dateStr]);

    if (existingPending) {
      return res.json({
        success: true,
        message: 'طلبك السابق معلق بانتظار موافقة المدير العام',
        request: existingPending
      });
    }

    const ins = await db.runAsync(`
      INSERT INTO overtime_requests (user_id, employee_id, request_date, reason, status)
      VALUES (?, ?, ?, ?, 'pending')
    `, [userId, user.employee_id || null, reqShiftDate, reason.trim()]);

    const newReq = await db.getAsync('SELECT * FROM overtime_requests WHERE id = ?', [ins.lastID]);

    // Mirror to manager_action_requests for the Unified Requests Page
    try {
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, new_values)
        VALUES (?, ?, ?, 'overtime', 'overtime_request', ?, ?, ?, 'pending', ?)
      `, [
        userId,
        user.name || 'موظف',
        user.role || 'employee',
        String(ins.lastID),
        `طلب وقت إضافي لتاريخ ${reqShiftDate}`,
        reason.trim() || '',
        JSON.stringify({ request_date: reqShiftDate })
      ]);
    } catch (e) {
      console.error('Error mirroring overtime request to manager_action_requests:', e);
    }

    // Socket.io notification to admin
    const io = req.app.get('io');
    if (io) {
      io.emit('overtime_request_submitted', {
        id: ins.lastID,
        user_id: userId,
        user_name: user.name,
        time: timeStr,
        reason: reason.trim()
      });
      io.emit('manager-action-request', {
        action_type: 'overtime',
        user_name: user.name || 'موظف',
        resource_title: `طلب وقت إضافي لتاريخ ${reqShiftDate}`,
        reason: reason.trim() || '',
        status: 'pending'
      });
    }

    res.status(201).json({
      success: true,
      message: 'تم إرسال طلب الوقت الإضافي للمدير العام بنجاح، بانتظار الموافقة وتحديد الساعات',
      request: newReq
    });
  } catch (err) {
    console.error('Error submitting overtime request:', err);
    res.status(500).json({ success: false, message: 'خطأ في إرسال طلب الوقت الإضافي: ' + err.message });
  }
});

// Check active approved overtime (Employee)
router.get('/overtime-requests/active', verifyToken, async (req, res) => {
  try {
    const { dateStr, timeStr, fullIso } = getLocalTimeData();
    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const settings = await getAttendanceSettings(db);
    const { startTime, endTime } = resolveEffectiveShift(user, settings);
    const shiftCtx = getShiftContext({ startTime, endTime, nowDateStr: dateStr, nowTimeStr: timeStr });

    const active = await db.getAsync(`
      SELECT * FROM overtime_requests
      WHERE user_id = ? AND request_date IN (?, ?) AND status = 'approved' AND is_used = 0
        AND datetime(?) <= datetime(expires_at)
      ORDER BY id DESC LIMIT 1
    `, [req.user.id, shiftCtx.shiftDate, dateStr, fullIso]);

    res.json({
      success: true,
      has_active_overtime: !!active,
      overtime: active || null
    });
  } catch (err) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'خطأ في تحميل بيانات الوقت الإضافي') });
  }
});

// List pending overtime requests (Admin)
router.get('/overtime-requests/pending', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { dateStr } = getLocalTimeData();
    const yesterdayStr = addDays(dateStr, -1);
    const requests = await db.allAsync(`
      SELECT otr.*, u.name as user_name, u.username as user_username, u.role as user_role, u.work_end_time,
             e.name as employee_name, e.job_title as employee_job_title
      FROM overtime_requests otr
      JOIN users u ON otr.user_id = u.id
      LEFT JOIN employees e ON otr.employee_id = e.id
      WHERE otr.request_date IN (?, ?) AND otr.status = 'pending'
      ORDER BY otr.id DESC
    `, [dateStr, yesterdayStr]);

    res.json({ success: true, requests });
  } catch (err) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'خطأ في تحميل طلبات الوقت الإضافي المعلقة') });
  }
});

// Respond to overtime request (Admin)
router.put('/overtime-requests/:id/respond', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, approved_hours = 1, admin_notes = '' } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'حالة الرد يجب أن تكون approved أو rejected' });
    }

    const reqRow = await db.getAsync('SELECT * FROM overtime_requests WHERE id = ?', [id]);
    if (!reqRow) return res.status(404).json({ success: false, message: 'طلب الوقت الإضافي غير موجود' });

    const hoursNum = Math.max(0.25, parseFloat(approved_hours) || 1);
    let expiresAt = null;

    if (status === 'approved') {
      const expDate = new Date(Date.now() + hoursNum * 3600 * 1000);
      expiresAt = getLocalTimeData(expDate).fullIso;
    }

    await db.runAsync(`
      UPDATE overtime_requests SET
        status = ?,
        approved_hours = ?,
        expires_at = ?,
        reviewed_by = ?,
        reviewed_at = CURRENT_TIMESTAMP,
        admin_notes = ?
      WHERE id = ?
    `, [status, hoursNum, expiresAt, req.user.id, admin_notes.trim(), id]);

    const updated = await db.getAsync('SELECT * FROM overtime_requests WHERE id = ?', [id]);

    const io = req.app.get('io');
    if (io) {
      io.emit('overtime_request_responded', {
        id,
        user_id: reqRow.user_id,
        status,
        approved_hours: hoursNum,
        expires_at: expiresAt,
        admin_notes
      });
    }

    res.json({
      success: true,
      message: status === 'approved'
        ? `تم اعتماد الوقت الإضافي (${hoursNum} ساعة) بنجاح للموظف حتى الساعة ${expiresAt ? expiresAt.split(' ')[1] : ''}`
        : 'تم رفض طلب الوقت الإضافي وإلزام الموظف بالانصراف فوراً',
      request: updated
    });
  } catch (err) {
    console.error('Error responding to overtime request:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'خطأ في الرد على طلب الوقت الإضافي') });
  }
});

// POST /api/attendance/absences/scan - detect absences for a date range (admin)
router.post('/absences/scan', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { from_date, to_date } = req.body || {};
    const result = await scanAbsences(db, { fromDate: from_date, toDate: to_date });

    const io = req.app.get('io');
    if (io && result.repeated.length > 0) {
      io.to('role:admin').to('perm:employees').emit('repeated-absence-alert', {
        repeated: result.repeated
      });
    }

    res.json({
      success: true,
      created: result.created,
      amount: result.amount,
      holidays: result.holidays,
      repeated: result.repeated,
      range: result.dates,
      message: result.created > 0
        ? `تم تسجيل ${result.created} يوم غياب بخصم إجمالي ${result.amount} ج.م`
        : 'لا توجد أيام غياب جديدة في هذه الفترة'
    });
  } catch (err) {
    console.error('Error scanning absences:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر حساب أيام الغياب') });
  }
});

// GET /api/attendance/holidays - list official holidays
router.get('/holidays', verifyToken, async (req, res) => {
  try {
    const rows = await db.allAsync('SELECT * FROM company_holidays ORDER BY holiday_date ASC');
    res.json({ success: true, holidays: rows || [] });
  } catch (err) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر جلب الأعياد') });
  }
});

// POST /api/attendance/holidays - add an official holiday
router.post('/holidays', verifyToken, requireAdmin, async (req, res) => {
  try {
    const date = String((req.body || {}).holiday_date || '').trim();
    const name = String((req.body || {}).name || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ success: false, message: 'صيغة التاريخ غير صالحة (YYYY-MM-DD)' });
    }

    await db.runAsync(
      `INSERT INTO company_holidays (holiday_date, name) VALUES (?, ?)
       ON CONFLICT(holiday_date) DO UPDATE SET name = excluded.name`,
      [date, name]
    );

    const holidays = await db.allAsync('SELECT * FROM company_holidays ORDER BY holiday_date ASC');
    res.status(201).json({ success: true, holidays: holidays || [] });
  } catch (err) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر إضافة العيد') });
  }
});

// GET /api/attendance/day-status?date=YYYY-MM-DD - today's (or any day's) status
router.get('/day-status', verifyToken, async (req, res) => {
  try {
    const date = String(req.query.date || '').trim() || require('../utils/shiftTime').getCairoTimeData().dateStr;
    const status = await resolveDayStatus(db, date);
    res.json({
      success: true,
      ...status,
      attendance_allowed: status.status !== 'holiday'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر جلب حالة اليوم') });
  }
});

// GET /api/attendance/day-decisions?from&to - candidate days (holidays and Fridays) with decisions
router.get('/day-decisions', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { addDays, getCairoTimeData } = require('../utils/shiftTime');
    const today = getCairoTimeData().dateStr;
    const from = String(req.query.from || '').trim() || today;
    const to = String(req.query.to || '').trim() || addDays(today, 14);

    const days = [];
    for (let cursor = from; cursor <= to; cursor = addDays(cursor, 1)) {
      const status = await resolveDayStatus(db, cursor);
      if (status.status === 'normal') continue;
      days.push(status);
    }

    const tomorrow = await tomorrowCandidates(db);
    res.json({ success: true, from, to, today, days, pending_tomorrow: tomorrow });
  } catch (err) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر جلب قرارات الأيام') });
  }
});

// POST /api/attendance/day-decisions - holiday or working day for a specific date
router.post('/day-decisions', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { date, status, note = '' } = req.body || {};
    const result = await setDayDecision(db, date, status, req.user.id, note);
    if (!result.ok) {
      return res.status(400).json({ success: false, message: result.message });
    }

    const resolved = await resolveDayStatus(db, result.date);
    const io = req.app.get('io');
    if (io) {
      // Every employee must know before the day starts.
      io.emit('workday-decision', {
        date: resolved.date,
        status: resolved.status,
        attendance_allowed: resolved.status !== 'holiday',
        name: resolved.name || '',
        note: resolved.note || ''
      });
    }

    res.json({
      success: true,
      ...resolved,
      message: resolved.status === 'holiday'
        ? `تم إعلان ${resolved.date} إجازة — سيُمنع تسجيل الحضور فيها`
        : `تم إعلان ${resolved.date} يوم عمل عادي — يُطبق نظام الحضور والانصراف والجزاءات`
    });
  } catch (err) {
    console.error('Error setting workday decision:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر حفظ قرار اليوم') });
  }
});

// GET /api/attendance/holidays/suggest?year=2026 - official list, not saved yet
router.get('/holidays/suggest', verifyToken, requireAdmin, async (req, res) => {
  try {
    const year = Number(req.query.year) || new Date().getFullYear();
    const result = buildYearHolidays(year);
    const saved = await db.allAsync(
      'SELECT holiday_date FROM company_holidays WHERE holiday_date BETWEEN ? AND ?',
      [`${year}-01-01`, `${year}-12-31`]
    );
    const savedDates = new Set((saved || []).map((row) => String(row.holiday_date).slice(0, 10)));

    res.json({
      success: true,
      year: result.year,
      complete: result.complete,
      holidays: result.holidays.map((holiday) => ({
        ...holiday,
        already_saved: savedDates.has(holiday.date)
      }))
    });
  } catch (err) {
    console.error('Error suggesting holidays:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر جلب اقتراح الأعياد') });
  }
});

// POST /api/attendance/holidays/import - add the official holidays of a year
router.post('/holidays/import', verifyToken, requireAdmin, async (req, res) => {
  try {
    const year = Number((req.body || {}).year) || new Date().getFullYear();
    const result = await importHolidaysForYear(db, year);
    const holidays = await db.allAsync(
      'SELECT * FROM company_holidays WHERE holiday_date BETWEEN ? AND ? ORDER BY holiday_date ASC',
      [`${year}-01-01`, `${year}-12-31`]
    );

    res.json({
      success: true,
      year,
      inserted: result.inserted,
      skipped: result.total - result.inserted,
      holidays: holidays || [],
      message: result.inserted > 0
        ? `تمت إضافة ${result.inserted} عيد رسمي لسنة ${year}`
        : `كل أعياد سنة ${year} مسجّلة بالفعل`
    });
  } catch (err) {
    console.error('Error importing holidays:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر استيراد الأعياد') });
  }
});

// DELETE /api/attendance/holidays/:id
router.delete('/holidays/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    await db.runAsync('DELETE FROM company_holidays WHERE id = ?', [req.params.id]);
    const holidays = await db.allAsync('SELECT * FROM company_holidays ORDER BY holiday_date ASC');
    res.json({ success: true, holidays: holidays || [] });
  } catch (err) {
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر حذف العيد') });
  }
});

module.exports = router;

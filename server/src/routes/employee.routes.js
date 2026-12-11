const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission, requireScopedActionToken } = require('../middleware/auth');
const { isValidRasterImageDataUrl, safeErrorMessage } = require('../utils/securityHelpers');
const { computePayroll, monthBounds } = require('../utils/payroll');
const { addDays, getCairoTimeData } = require('../utils/shiftTime');
const requireEmployeeDeleteAction = requireScopedActionToken({ actionTypes: ['delete'], resourceNames: ['موظف', 'employee'] });

// GET /api/employees - List all employees with linked accounts, commissions, advances & deductions
router.get('/', verifyToken, requireAdmin, async (req, res) => {
  try {
    const employees = await db.allAsync(`
      SELECT e.*,
        (SELECT face_photo FROM users WHERE employee_id = e.id AND face_photo IS NOT NULL LIMIT 1) as existing_face_photo,
        (SELECT fingerprint_credential FROM users WHERE employee_id = e.id AND fingerprint_credential IS NOT NULL LIMIT 1) as existing_fingerprint_credential,
        COALESCE((
          SELECT json_group_array(json_object(
            'id', u.id, 
            'name', u.name, 
            'username', u.username, 
            'role', u.role, 
            'job_title', u.job_title,
            'status', u.status,
            'face_photo', u.face_photo,
            'fingerprint_credential', u.fingerprint_credential
          ))
          FROM users u
          WHERE u.employee_id = e.id AND u.role != 'admin'
        ), '[]') as linked_accounts_json,
        COALESCE((
          SELECT SUM(commission_amount)
          FROM employee_commissions
          WHERE employee_id = e.id AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')
        ), 0) as current_month_commissions,
        COALESCE((
          SELECT SUM(commission_amount)
          FROM employee_commissions
          WHERE employee_id = e.id
        ), 0) as total_commissions_earned,
        COALESCE((
          SELECT SUM(amount)
          FROM employee_advances
          WHERE employee_id = e.id AND strftime('%Y-%m', advance_date) = strftime('%Y-%m', 'now')
        ), 0) as current_month_advances,
        COALESCE((
          SELECT SUM(amount)
          FROM employee_deductions
          WHERE employee_id = e.id AND strftime('%Y-%m', deduction_date) = strftime('%Y-%m', 'now')
        ), 0) as current_month_deductions,
        COALESCE((
          SELECT SUM(days_count)
          FROM employee_leaves
          WHERE employee_id = e.id AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
        ), 0) as current_year_leaves_taken
      FROM employees e
      WHERE e.id NOT IN (SELECT DISTINCT employee_id FROM users WHERE role = 'admin' AND employee_id IS NOT NULL)
      ORDER BY e.id ASC
    `);

    const formatted = employees.map(emp => {
      let linked = [];
      try {
        linked = JSON.parse(emp.linked_accounts_json || '[]');
      } catch (e) {
        linked = [];
      }
      linked = Array.isArray(linked) ? linked.filter(a => a && a.id) : [];
      const basic = Number(emp.basic_salary) || 0;
      const curComm = Number(emp.current_month_commissions) || 0;
      const curAdv = Number(emp.current_month_advances) || 0;
      const curDed = Number(emp.current_month_deductions) || 0;
      const gross = emp.salary_type === 'commission' ? curComm : basic + curComm;
      const netPayable = Math.max(0, gross - curAdv - curDed);
      const allowedLeaves = Number(emp.allowed_leave_days) || 21;
      const takenLeaves = Number(emp.current_year_leaves_taken) || 0;

      return {
        ...emp,
        linked_accounts: linked,
        total_monthly_gross: gross,
        total_monthly_advances: curAdv,
        total_monthly_deductions: curDed,
        total_monthly_payable: netPayable,
        leaves_summary: {
          allowed: allowedLeaves,
          taken: takenLeaves,
          remaining: Math.max(0, allowedLeaves - takenLeaves)
        }
      };
    });

    res.json({ success: true, employees: formatted });
  } catch (error) {
    console.error('Error fetching employees:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات الموظفين: ' + error.message });
  }
});

// Helper to ensure employee record for a non-admin user (Admin is Project Owner / First Partner, NEVER an employee)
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
// Self-Service Leave Endpoints
// -------------------------------------------------------------
router.get('/my-leaves', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    if (user?.role === 'admin') {
      return res.json({
        success: true,
        is_owner: true,
        employee: null,
        leaves: [],
        summary: { allowed_days: 0, used_days: 0, remaining_days: 0 },
        message: 'حساب المدير العام هو مالك المشروع وأول الشركاء وليس موظفاً'
      });
    }
    const emp = await getOrCreateEmployeeForUser(user);
    if (!emp) {
      return res.status(404).json({ success: false, message: 'لم يتم العثور على ملف موظف مرتبط بهذا الحساب' });
    }

    const leaves = await db.allAsync(`
      SELECT el.*, 
             u.name as reviewer_name
      FROM employee_leaves el
      LEFT JOIN users u ON el.reviewed_by = u.id
      WHERE el.user_id = ? OR el.employee_id = ?
      ORDER BY el.start_date DESC, el.id DESC
    `, [userId, emp.id]);

    const leavesRes = await db.getAsync(`
      SELECT COALESCE(SUM(days_count), 0) as taken
      FROM employee_leaves
      WHERE (user_id = ? OR employee_id = ?) AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
    `, [userId, emp.id]);

    const allowed = Number(emp.allowed_leave_days) || 21;
    const taken = Number(leavesRes?.taken || 0);

    res.json({
      success: true,
      employee: {
        id: emp.id,
        name: emp.name,
        code: emp.code,
        job_title: emp.job_title
      },
      leaves,
      summary: {
        allowed_days: allowed,
        used_days: taken,
        remaining_days: Math.max(0, allowed - taken)
      }
    });
  } catch (error) {
    console.error('Error fetching my leaves:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات الإجازات: ' + error.message });
  }
});

router.post('/my-leave-request', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { start_date, end_date, days_count, leave_type = 'annual', reason = '', notes = '' } = req.body;

    if (!start_date || !end_date) {
      return res.status(400).json({ success: false, message: 'تاريخ بداية ونهاية الإجازة مطلوبان' });
    }

    const startD = new Date(`${start_date}T00:00:00Z`);
    const endD = new Date(`${end_date}T00:00:00Z`);
    if (isNaN(startD.getTime()) || isNaN(endD.getTime()) || endD < startD) {
      return res.status(400).json({ success: false, message: 'تواريخ الإجازة غير صالحة أو تاريخ النهاية يسبق البداية' });
    }
    const calendarDays = Math.round((endD - startD) / 86400000) + 1;

    const numDays = Number(days_count);
    if (!Number.isFinite(numDays) || !Number.isInteger(numDays) || numDays <= 0 || numDays > calendarDays) {
      return res.status(400).json({ success: false, message: `عدد أيام الإجازة غير صالح (الحد الأقصى للفترة: ${calendarDays} يوم)` });
    }

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    const emp = await getOrCreateEmployeeForUser(user);
    if (!emp) {
      return res.status(404).json({ success: false, message: 'ملف الموظف غير موجود' });
    }

    if (leave_type === 'annual') {
      const leavesRes = await db.getAsync(`
        SELECT COALESCE(SUM(days_count), 0) as taken
        FROM employee_leaves
        WHERE (user_id = ? OR employee_id = ?) AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
      `, [userId, emp.id]);
      const allowed = Number(emp.allowed_leave_days) || 21;
      const taken = Number(leavesRes?.taken || 0);
      const remaining = Math.max(0, allowed - taken);
      if (numDays > remaining) {
        return res.status(400).json({ 
          success: false, 
          message: `عذراً، رصيد إجازاتك المتبقي (${remaining} يوم) لا يكفي لطلب إجازة (${numDays} يوم)` 
        });
      }
    }

    const result = await db.runAsync(`
      INSERT INTO employee_leaves (
        employee_id, user_id, start_date, end_date, days_count, leave_type, reason, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `, [
      emp.id,
      userId,
      start_date,
      end_date,
      numDays,
      leave_type,
      reason.trim(),
      notes.trim()
    ]);

    const newLeave = await db.getAsync('SELECT * FROM employee_leaves WHERE id = ?', [result.lastID]);

    // Mirror to manager_action_requests for the Unified Requests Page
    try {
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, old_values, new_values)
        VALUES (?, ?, 'employee', 'leave', 'employee_leave', ?, ?, ?, 'pending', ?, ?)
      `, [
        userId,
        emp.name || 'موظف',
        String(result.lastID),
        `طلب إجازة (${leave_type}) لمدة ${numDays} يوم (${start_date} إلى ${end_date})`,
        reason.trim() || notes.trim() || '',
        JSON.stringify({ start_date, end_date }),
        JSON.stringify({ days_count: numDays, leave_type })
      ]);
    } catch (e) {
      console.error('Error mirroring leave request to manager_action_requests:', e);
    }

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:employees').emit('leave_request_submitted', {
        id: result.lastID,
        employee_name: emp.name,
        days_count: numDays,
        start_date,
        end_date,
        reason
      });
      io.to('role:admin').emit('manager-action-request', {
        action_type: 'leave',
        user_name: emp.name || 'موظف',
        resource_title: `طلب إجازة (${leave_type}) لمدة ${numDays} يوم (${start_date} إلى ${end_date})`,
        reason: reason.trim() || '',
        status: 'pending'
      });
    }

    res.status(201).json({
      success: true,
      message: 'تم إرسال طلب الإجازة للمدير بنجاح، بانتظار المراجعة والاعتماد',
      leave: newLeave
    });
  } catch (error) {
    console.error('Error submitting leave request:', error);
    res.status(500).json({ success: false, message: 'خطأ في إرسال طلب الإجازة: ' + error.message });
  }
});

router.get('/leaves/all-requests', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { status, employee_id, year } = req.query;
    let query = `
      SELECT el.*, 
             e.name as employee_name, 
             e.code as employee_code, 
             e.job_title as employee_job_title,
             e.allowed_leave_days,
             u.username as user_username,
             reviewer.name as reviewer_name
      FROM employee_leaves el
      LEFT JOIN employees e ON el.employee_id = e.id
      LEFT JOIN users u ON el.user_id = u.id
      LEFT JOIN users reviewer ON el.reviewed_by = reviewer.id
      WHERE 1=1
    `;
    const params = [];

    if (status && status !== 'all') {
      query += ` AND el.status = ?`;
      params.push(status);
    }

    if (employee_id) {
      query += ` AND el.employee_id = ?`;
      params.push(employee_id);
    }

    if (year) {
      query += ` AND strftime('%Y', el.start_date) = ?`;
      params.push(year);
    }

    query += ` ORDER BY CASE WHEN el.status = 'pending' THEN 0 ELSE 1 END, el.start_date DESC, el.id DESC`;

    const leaves = await db.allAsync(query, params);

    res.json({ success: true, leaves });
  } catch (error) {
    res.status(500).json({ success: false, message: 'خطأ في جلب طلبات الإجازات: ' + error.message });
  }
});

router.put('/leaves/:leaveId/respond', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { leaveId } = req.params;
    const { status, admin_notes = '' } = req.body;

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'حالة الرد يجب أن تكون approved أو rejected' });
    }

    const leave = await db.getAsync(`
      SELECT el.*, e.name as employee_name 
      FROM employee_leaves el
      LEFT JOIN employees e ON el.employee_id = e.id
      WHERE el.id = ?
    `, [leaveId]);

    if (!leave) {
      return res.status(404).json({ success: false, message: 'طلب الإجازة غير موجود' });
    }

    // Policy: an annual leave must fit inside the employee's remaining balance. The manager
    // can still override deliberately with force=true.
    if (status === 'approved' && (leave.leave_type || 'annual') === 'annual' && req.body.force !== true) {
      const year = String(leave.start_date).slice(0, 4);
      const emp = await db.getAsync('SELECT allowed_leave_days FROM employees WHERE id = ?', [leave.employee_id]);
      const allowed = Number(emp?.allowed_leave_days ?? 21);
      const usedRow = await db.getAsync(
        `SELECT COALESCE(SUM(days_count), 0) AS used FROM employee_leaves
         WHERE employee_id = ? AND status = 'approved' AND COALESCE(leave_type, 'annual') = 'annual'
           AND substr(start_date, 1, 4) = ?`,
        [leave.employee_id, year]
      );
      const remaining = Math.max(0, allowed - Number(usedRow?.used || 0));
      if (Number(leave.days_count || 0) > remaining) {
        return res.status(400).json({
          success: false,
          insufficient_leave_balance: true,
          allowed_days: allowed,
          remaining_days: remaining,
          requested_days: Number(leave.days_count || 0),
          message: `رصيد الإجازات السنوية لا يكفي: المتبقي ${remaining} يوم والمطلوب ${leave.days_count} يوم. للاعتماد رغم ذلك أرسل force=true.`
        });
      }
    }

    const upd = await db.runAsync(`
      UPDATE employee_leaves SET
        status = ?,
        admin_notes = ?,
        reviewed_at = CURRENT_TIMESTAMP,
        reviewed_by = ?
      WHERE id = ? AND status = 'pending'
    `, [status, admin_notes.trim(), req.user.id, leaveId]);

    if (!upd || upd.changes !== 1) {
      return res.status(409).json({ success: false, message: 'تم البت في طلب الإجازة مسبقاً' });
    }

    // Unpaid leave is a financial event, not only an attendance one: it must reach the payroll
    // through the deductions table (where the payroll calculator already reads from).
    if (status === 'approved' && (leave.leave_type || 'annual') === 'unpaid') {
      try {
        const emp = await db.getAsync('SELECT basic_salary FROM employees WHERE id = ?', [leave.employee_id]);
        const dailyRate = Number(emp?.basic_salary || 0) / 30;
        const days = Number(leave.days_count || 0);
        const amount = Math.round(dailyRate * days * 100) / 100;

        const already = await db.getAsync(
          "SELECT id FROM employee_deductions WHERE employee_id = ? AND deduction_type = 'unpaid_leave' AND notes LIKE ?",
          [leave.employee_id, `%leave#${leaveId}%`]
        );

        if (amount > 0 && !already) {
          await db.runAsync(
            `INSERT INTO employee_deductions
               (employee_id, deduction_date, deduction_type, days_deducted, amount, reason, notes)
             VALUES (?, ?, 'unpaid_leave', ?, ?, ?, ?)`,
            [
              leave.employee_id,
              leave.start_date,
              days,
              amount,
              `خصم إجازة بدون راتب (${days} يوم)`,
              `leave#${leaveId} — ${leave.reason || ''}`
            ]
          );

          const io = req.app.get('io');
          if (io) {
            io.to('role:admin').to('perm:employees').emit('employee-deduction-added', {
              employee_id: leave.employee_id,
              employee_name: leave.employee_name,
              deduction_type: 'unpaid_leave',
              amount
            });
          }
        }
      } catch (e) {
        console.error('Unpaid leave deduction warning:', e.message);
      }
    }

    await db.runAsync(`
      UPDATE manager_action_requests
      SET status = ?, admin_id = ?, admin_name = ?, admin_notes = ?, resolved_at = CURRENT_TIMESTAMP
      WHERE action_type = 'leave' AND resource_id = ? AND status = 'pending'
    `, [status, req.user.id, req.user.name || 'المدير العام', admin_notes.trim(), String(leaveId)]);

    const updated = await db.getAsync('SELECT * FROM employee_leaves WHERE id = ?', [leaveId]);

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:employees').to(`user:${leave.user_id}`).emit('leave_request_responded', {
        id: leaveId,
        employee_id: leave.employee_id,
        user_id: leave.user_id,
        status,
        admin_notes
      });
    }

    res.json({
      success: true,
      message: status === 'approved' 
        ? `تم اعتماد طلب الإجازة للموظف (${leave.employee_name}) بنجاح. سيتم إلغاء تنشيط الحساب تلقائياً في أيام الإجازة.`
        : `تم رفض طلب الإجازة للموظف (${leave.employee_name})`,
      leave: updated
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'خطأ في معالجة طلب الإجازة: ' + error.message });
  }
});

// -------------------------------------------------------------
// Self-Service Employee Personal Account, Payroll & Notifications
// -------------------------------------------------------------
router.get('/my-account/statement', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    if (user?.role === 'admin') {
      return res.json({
        success: true,
        is_owner: true,
        employee: {
          id: null,
          code: 'OWNER',
          name: user.name || 'المدير العام',
          phone: user.phone || '',
          job_title: 'مالك المشروع والشريك الأول',
          salary_type: 'owner',
          basic_salary: 0,
          allowed_leave_days: 0,
          status: 'active'
        },
        period: { month: req.query.month || new Date().toISOString().slice(0, 7) },
        summary: {
          basic_salary: 0,
          total_commissions: 0,
          total_gross: 0,
          total_advances: 0,
          total_deductions: 0,
          total_payable: 0,
          total_settled_paid: 0,
          is_month_settled: false,
          commissions_count: 0,
          advances_count: 0,
          deductions_count: 0,
          leaves_count: 0
        },
        leave_balance: { allowed_days: 0, used_days: 0, remaining_days: 0 },
        unseen_deductions_count: 0,
        commissions: [],
        advances: [],
        advance_requests: [],
        deductions: [],
        leaves: [],
        settlements: [],
        current_month_settlements: [],
        message: 'المدير العام هو مالك المشروع وأول الشركاء ولا يُحتسب ضمن الموظفين'
      });
    }
    const emp = await getOrCreateEmployeeForUser(user);
    if (!emp) {
      return res.status(404).json({ success: false, message: 'لم يتم العثور على ملف موظف مرتبط بهذا الحساب' });
    }

    const month = req.query.month !== undefined ? req.query.month : new Date().toISOString().slice(0, 7);
    const isAllMonths = !month || month === 'all';

    // 1. Commissions (including approved overtime rewards)
    let commClause = 'WHERE employee_id = ?';
    const commParams = [emp.id];
    if (!isAllMonths) {
      commClause += " AND strftime('%Y-%m', created_at) = ?";
      commParams.push(month);
    }
    const commissions = await db.allAsync(`
      SELECT * FROM employee_commissions
      ${commClause}
      ORDER BY created_at DESC, id DESC
    `, commParams);

    // 2. Disbursed Advances (السلف المعتمدة والمصروفة)
    let advClause = 'WHERE employee_id = ?';
    const advParams = [emp.id];
    if (!isAllMonths) {
      advClause += " AND strftime('%Y-%m', advance_date) = ?";
      advParams.push(month);
    }
    const advances = await db.allAsync(`
      SELECT * FROM employee_advances
      ${advClause}
      ORDER BY advance_date DESC, id DESC
    `, advParams);

    // 2.1 Advance Requests (طلبات السلف)
    let advanceRequests = [];
    try {
      let reqClause = 'WHERE (user_id = ? OR employee_id = ?)';
      const reqParams = [userId, emp.id];
      if (!isAllMonths) {
        reqClause += " AND strftime('%Y-%m', created_at) = ?";
        reqParams.push(month);
      }
      advanceRequests = await db.allAsync(`
        SELECT * FROM employee_advance_requests
        ${reqClause}
        ORDER BY id DESC
      `, reqParams);
    } catch (e) {}

    // 3. Deductions & Penalties (الخصومات وأسبابها)
    let dedClause = 'WHERE employee_id = ?';
    const dedParams = [emp.id];
    if (!isAllMonths) {
      dedClause += " AND strftime('%Y-%m', deduction_date) = ?";
      dedParams.push(month);
    }
    const deductions = await db.allAsync(`
      SELECT * FROM employee_deductions
      ${dedClause}
      ORDER BY deduction_date DESC, id DESC
    `, dedParams);

    const unseenRow = await db.getAsync(`
      SELECT COUNT(*) as count
      FROM employee_deductions
      WHERE employee_id = ? AND (is_notified_seen = 0 OR is_notified_seen IS NULL)
    `, [emp.id]);

    // 4. Leaves & Balance (الإجازات ورصيدها)
    let leavesClause = 'WHERE (el.employee_id = ? OR el.user_id = ?)';
    const leavesParams = [emp.id, userId];
    if (!isAllMonths) {
      leavesClause += " AND (strftime('%Y-%m', el.start_date) = ? OR strftime('%Y-%m', el.end_date) = ?)";
      leavesParams.push(month, month);
    }
    const leaves = await db.allAsync(`
      SELECT el.*, u.name as reviewer_name
      FROM employee_leaves el
      LEFT JOIN users u ON el.reviewed_by = u.id
      ${leavesClause}
      ORDER BY el.start_date DESC, el.id DESC
    `, leavesParams);

    const leavesYearRes = await db.getAsync(`
      SELECT COALESCE(SUM(days_count), 0) as taken
      FROM employee_leaves
      WHERE (employee_id = ? OR user_id = ?) AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
    `, [emp.id, userId]);

    const allowedLeaves = Number(emp.allowed_leave_days) || 21;
    const usedLeaves = Number(leavesYearRes?.taken || 0);

    // 5. Salary Settlements History & Current Month Settlement (تقفيلات المرتب)
    const settlements = await db.allAsync(`
      SELECT * FROM employee_salary_settlements
      WHERE employee_id = ?
      ORDER BY month DESC, id DESC
    `, [emp.id]);

    const currentMonthSettlements = isAllMonths
      ? settlements
      : settlements.filter(s => s.month === month);

    const totalCommissions = commissions.reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
    const totalAdvances = advances.reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
    const totalDeductions = deductions.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
    const basicSalary = emp.salary_type === 'commission' ? 0 : Number(emp.basic_salary || 0);
    const totalGross = basicSalary + totalCommissions;
    const totalPayable = Math.max(0, totalGross - totalAdvances - totalDeductions);
    const totalSettledPaid = currentMonthSettlements.reduce((sum, s) => sum + (Number(s.paid_amount) || 0), 0);

    res.json({
      success: true,
      employee: {
        id: emp.id,
        code: emp.code,
        name: emp.name,
        phone: emp.phone,
        job_title: emp.job_title,
        salary_type: emp.salary_type,
        basic_salary: Number(emp.basic_salary || 0),
        allowed_leave_days: allowedLeaves,
        status: emp.status,
        work_start_time: user?.work_start_time || null,
        work_end_time: user?.work_end_time || null
      },
      period: { month: isAllMonths ? 'all' : month },
      summary: {
        basic_salary: basicSalary,
        total_commissions: totalCommissions,
        total_gross: totalGross,
        total_advances: totalAdvances,
        total_deductions: totalDeductions,
        total_payable: totalPayable,
        total_settled_paid: totalSettledPaid,
        is_month_settled: currentMonthSettlements.length > 0,
        commissions_count: commissions.length,
        advances_count: advances.length,
        deductions_count: deductions.length,
        leaves_count: leaves.length
      },
      leave_balance: {
        allowed_days: allowedLeaves,
        used_days: usedLeaves,
        remaining_days: Math.max(0, allowedLeaves - usedLeaves)
      },
      unseen_deductions_count: Number(unseenRow?.count || 0),
      commissions,
      advances,
      advance_requests: advanceRequests,
      deductions,
      leaves,
      settlements,
      current_month_settlements: currentMonthSettlements
    });
  } catch (error) {
    console.error('Error fetching my employee statement:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب تفاصيل حسابك: ' + error.message });
  }
});

router.get('/my-account/notifications', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    const emp = await getOrCreateEmployeeForUser(user);
    if (!emp) {
      return res.json({ success: true, unseen_count: 0, unseen_deductions: [], recent_deductions: [] });
    }

    const unseenDeductions = await db.allAsync(`
      SELECT * FROM employee_deductions
      WHERE employee_id = ? AND (is_notified_seen = 0 OR is_notified_seen IS NULL)
      ORDER BY deduction_date DESC, id DESC
    `, [emp.id]);

    const recentDeductions = await db.allAsync(`
      SELECT * FROM employee_deductions
      WHERE employee_id = ?
      ORDER BY deduction_date DESC, id DESC
      LIMIT 25
    `, [emp.id]);

    res.json({
      success: true,
      employee_id: emp.id,
      unseen_count: unseenDeductions.length,
      unseen_deductions: unseenDeductions,
      recent_deductions: recentDeductions
    });
  } catch (error) {
    console.error('Error fetching employee deduction notifications:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب إشعارات الخصومات' });
  }
});

router.post('/my-account/notifications/mark-seen', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    const emp = await getOrCreateEmployeeForUser(user);
    if (!emp) {
      return res.json({ success: true, updated: 0 });
    }

    const { deduction_ids } = req.body || {};
    if (Array.isArray(deduction_ids) && deduction_ids.length > 0) {
      const cleanIds = deduction_ids.map(n => Number(n)).filter(n => !isNaN(n) && n > 0);
      if (cleanIds.length > 0) {
        const placeholders = cleanIds.map(() => '?').join(',');
        await db.runAsync(
          `UPDATE employee_deductions
           SET is_notified_seen = 1, notified_seen_at = CURRENT_TIMESTAMP
           WHERE employee_id = ? AND id IN (${placeholders})`,
          [emp.id, ...cleanIds]
        );
      }
    } else {
      await db.runAsync(
        `UPDATE employee_deductions
         SET is_notified_seen = 1, notified_seen_at = CURRENT_TIMESTAMP
         WHERE employee_id = ? AND (is_notified_seen = 0 OR is_notified_seen IS NULL)`,
        [emp.id]
      );
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('employee-deduction-seen', { employee_id: emp.id, user_id: userId });
    }

    res.json({ success: true, message: 'تم تأكيد الاطلاع على إشعارات الخصومات' });
  } catch (error) {
    console.error('Error marking deduction notifications as seen:', error);
    res.status(500).json({ success: false, message: 'خطأ في تحديث حالة الإشعارات' });
  }
});

// GET /api/employees/:id - Get single employee details
router.get('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const employee = await db.getAsync('SELECT * FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const linkedAccounts = await db.allAsync(
      'SELECT id, name, username, role, job_title, status FROM users WHERE employee_id = ?',
      [id]
    );

    const leavesRes = await db.getAsync(`
      SELECT COALESCE(SUM(days_count), 0) as taken
      FROM employee_leaves
      WHERE employee_id = ? AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
    `, [id]);

    const allowed = Number(employee.allowed_leave_days) || 21;
    const taken = Number(leavesRes?.taken || 0);

    res.json({
      success: true,
      employee: {
        ...employee,
        linked_accounts: linkedAccounts,
        leaves_summary: {
          allowed,
          taken,
          remaining: Math.max(0, allowed - taken)
        }
      }
    });
  } catch (error) {
    console.error('Error fetching employee details:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات الموظف: ' + error.message });
  }
});

// POST /api/employees - Create new employee
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  try {
    const {
      name,
      code,
      national_id,
      national_id_image = '',
      phone = '',
      job_title = '',
      salary_type = 'fixed',
      basic_salary = 0,
      commission_target = 'all_sales',
      commission_calculation_base = 'sales',
      target_department = '',
      sales_commission_percentage = 0,
      work_order_commission_type = 'percentage',
      work_order_commission_value = 0,
      allowed_leave_days = 21,
      notes = ''
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'اسم الموظف حقل إجباري' });
    }

    const cleanNid = String(national_id || '').trim();
    if (!cleanNid) {
      return res.status(400).json({ success: false, message: 'الرقم القومي حقل إجباري' });
    }
    if (cleanNid.length !== 14 || !/^\d{14}$/.test(cleanNid)) {
      return res.status(400).json({ success: false, message: 'الرقم القومي يجب أن يتكون من 14 رقماً دقيقاً' });
    }

    // Check national_id uniqueness
    const existingNid = await db.getAsync('SELECT id, name FROM employees WHERE national_id = ?', [cleanNid]);
    if (existingNid) {
      return res.status(400).json({
        success: false,
        message: `الرقم القومي (${cleanNid}) مسجل مسبقاً للموظف (${existingNid.name})`
      });
    }

    if (!isValidRasterImageDataUrl(national_id_image)) {
      return res.status(400).json({ success: false, message: 'صورة البطاقة يجب أن تكون بصيغة صورة صالحة (PNG/JPEG/WEBP حتى 5MB)' });
    }

    // Generate or validate code
    let finalCode = (code || '').trim();
    if (!finalCode) {
      const countRes = await db.getAsync('SELECT COUNT(*) as c FROM employees');
      finalCode = 'EMP-' + String((countRes?.c || 0) + 1).padStart(3, '0');
    }

    const existingCode = await db.getAsync('SELECT id FROM employees WHERE code = ?', [finalCode]);
    if (existingCode) {
      return res.status(400).json({ success: false, message: `كود الموظف (${finalCode}) مسجل مسبقاً، يرجى اختيار كود آخر` });
    }

    const result = await db.runAsync(`
      INSERT INTO employees (
        code, name, national_id, national_id_image, phone, job_title,
        salary_type, basic_salary, commission_target, commission_calculation_base, target_department,
        sales_commission_percentage, work_order_commission_type,
        work_order_commission_value, allowed_leave_days, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `, [
      finalCode,
      name.trim(),
      cleanNid,
      national_id_image || '',
      phone ? phone.trim() : '',
      job_title ? job_title.trim() : '',
      salary_type || 'fixed',
      Number(basic_salary) || 0,
      commission_target || 'all_sales',
      commission_calculation_base === 'profit' ? 'profit' : 'sales',
      target_department ? target_department.trim() : '',
      Number(sales_commission_percentage) || 0,
      work_order_commission_type || 'percentage',
      Number(work_order_commission_value) || 0,
      allowed_leave_days !== undefined ? Number(allowed_leave_days) : 21,
      notes ? notes.trim() : ''
    ]);

    const newEmployee = await db.getAsync('SELECT * FROM employees WHERE id = ?', [result.lastID]);

    res.status(201).json({
      success: true,
      message: 'تم إضافة الموظف بنجاح',
      employee: {
        ...newEmployee,
        linked_accounts: [],
        leaves_summary: {
          allowed: Number(newEmployee.allowed_leave_days) || 21,
          taken: 0,
          remaining: Number(newEmployee.allowed_leave_days) || 21
        }
      }
    });
  } catch (error) {
    console.error('Error creating employee:', error);
    res.status(500).json({ success: false, message: 'خطأ في إضافة الموظف: ' + error.message });
  }
});

// PUT /api/employees/:id - Update employee
router.put('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await db.getAsync('SELECT * FROM employees WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const {
      name,
      code,
      national_id,
      national_id_image,
      phone,
      job_title,
      salary_type,
      basic_salary,
      commission_target,
      commission_calculation_base,
      target_department,
      sales_commission_percentage,
      work_order_commission_type,
      work_order_commission_value,
      allowed_leave_days,
      status,
      notes
    } = req.body;

    const finalName = name !== undefined ? name.trim() : existing.name;
    const finalCode = code !== undefined ? code.trim() : existing.code;
    const finalNid = national_id !== undefined ? String(national_id).trim() : existing.national_id;

    if (national_id_image !== undefined && !isValidRasterImageDataUrl(national_id_image)) {
      return res.status(400).json({ success: false, message: 'صورة البطاقة يجب أن تكون بصيغة صورة صالحة (PNG/JPEG/WEBP حتى 5MB)' });
    }

    if (finalNid && (finalNid.length !== 14 || !/^\d{14}$/.test(finalNid))) {
      return res.status(400).json({ success: false, message: 'الرقم القومي يجب أن يتكون من 14 رقماً' });
    }

    // Check code collision
    if (finalCode !== existing.code) {
      const codeColl = await db.getAsync('SELECT id FROM employees WHERE code = ? AND id != ?', [finalCode, id]);
      if (codeColl) {
        return res.status(400).json({ success: false, message: `كود الموظف (${finalCode}) مسجل لموظف آخر` });
      }
    }

    // Check national_id collision
    if (finalNid !== existing.national_id) {
      const nidColl = await db.getAsync('SELECT id, name FROM employees WHERE national_id = ? AND id != ?', [finalNid, id]);
      if (nidColl) {
        return res.status(400).json({ success: false, message: `الرقم القومي (${finalNid}) مسجل لموظف آخر (${nidColl.name})` });
      }
    }

    await db.runAsync(`
      UPDATE employees SET
        code = ?,
        name = ?,
        national_id = ?,
        national_id_image = COALESCE(?, national_id_image),
        phone = ?,
        job_title = ?,
        salary_type = ?,
        basic_salary = ?,
        commission_target = ?,
        commission_calculation_base = ?,
        target_department = ?,
        sales_commission_percentage = ?,
        work_order_commission_type = ?,
        work_order_commission_value = ?,
        allowed_leave_days = ?,
        status = ?,
        notes = ?
      WHERE id = ?
    `, [
      finalCode,
      finalName,
      finalNid,
      national_id_image !== undefined ? national_id_image : existing.national_id_image,
      phone !== undefined ? phone.trim() : existing.phone,
      job_title !== undefined ? job_title.trim() : existing.job_title,
      salary_type !== undefined ? salary_type : existing.salary_type,
      basic_salary !== undefined ? Number(basic_salary) : existing.basic_salary,
      commission_target !== undefined ? commission_target : existing.commission_target,
      commission_calculation_base !== undefined ? (commission_calculation_base === 'profit' ? 'profit' : 'sales') : (existing.commission_calculation_base || 'sales'),
      target_department !== undefined ? target_department.trim() : existing.target_department,
      sales_commission_percentage !== undefined ? Number(sales_commission_percentage) : existing.sales_commission_percentage,
      work_order_commission_type !== undefined ? work_order_commission_type : existing.work_order_commission_type,
      work_order_commission_value !== undefined ? Number(work_order_commission_value) : existing.work_order_commission_value,
      allowed_leave_days !== undefined ? Number(allowed_leave_days) : (existing.allowed_leave_days || 21),
      status !== undefined ? status : existing.status,
      notes !== undefined ? notes.trim() : existing.notes,
      id
    ]);

    const updated = await db.getAsync('SELECT * FROM employees WHERE id = ?', [id]);
    const linkedAccounts = await db.allAsync(
      'SELECT id, name, username, role, job_title, status FROM users WHERE employee_id = ?',
      [id]
    );

    res.json({
      success: true,
      message: 'تم تحديث بيانات الموظف بنجاح',
      employee: {
        ...updated,
        linked_accounts: linkedAccounts
      }
    });
  } catch (error) {
    console.error('Error updating employee:', error);
    res.status(500).json({ success: false, message: 'خطأ في تحديث بيانات الموظف: ' + error.message });
  }
});

// POST /api/employees/:id/link-account - Link a user account to employee
router.post('/:id/link-account', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { user_id } = req.body;

    if (!user_id) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد حساب المستخدم المراد ربطه' });
    }

    const employee = await db.getAsync('SELECT * FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [user_id]);
    if (!user) {
      return res.status(404).json({ success: false, message: 'حساب المستخدم غير موجود' });
    }

    await db.runAsync('UPDATE users SET employee_id = ? WHERE id = ?', [id, user_id]);

    // Auto-inherit biometrics if this user account lacks them
    const existingBio = await db.getAsync(`
      SELECT face_photo, fingerprint_credential FROM users 
      WHERE employee_id = ? AND id != ? AND (face_photo IS NOT NULL OR fingerprint_credential IS NOT NULL)
      ORDER BY id ASC LIMIT 1
    `, [id, user_id]);

    if (existingBio) {
      if (!user.face_photo && existingBio.face_photo) {
        await db.runAsync('UPDATE users SET face_photo = ? WHERE id = ?', [existingBio.face_photo, user_id]);
      }
      if (!user.fingerprint_credential && existingBio.fingerprint_credential) {
        await db.runAsync('UPDATE users SET fingerprint_credential = ? WHERE id = ?', [existingBio.fingerprint_credential, user_id]);
      }
    }

    const linkedAccounts = await db.allAsync(
      'SELECT id, name, username, role, job_title, status FROM users WHERE employee_id = ?',
      [id]
    );

    res.json({
      success: true,
      message: `تم ربط حساب المستخدم (${user.name} - @${user.username}) بالموظف (${employee.name}) بنجاح`,
      linked_accounts: linkedAccounts
    });
  } catch (error) {
    console.error('Error linking account to employee:', error);
    res.status(500).json({ success: false, message: 'خطأ في ربط الحساب بالموظف: ' + error.message });
  }
});

// DELETE /api/employees/:id/unlink-account/:userId - Unlink a user account from employee
router.delete('/:id/unlink-account/:userId', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id, userId } = req.params;

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [userId]);
    if (!user) {
      return res.status(404).json({ success: false, message: 'حساب المستخدم غير موجود' });
    }

    await db.runAsync('UPDATE users SET employee_id = NULL WHERE id = ? AND employee_id = ?', [userId, id]);

    const linkedAccounts = await db.allAsync(
      'SELECT id, name, username, role, job_title, status FROM users WHERE employee_id = ?',
      [id]
    );

    res.json({
      success: true,
      message: `تم إلغاء ربط الحساب (@${user.username}) من الموظف بنجاح`,
      linked_accounts: linkedAccounts
    });
  } catch (error) {
    console.error('Error unlinking account from employee:', error);
    res.status(500).json({ success: false, message: 'خطأ في إلغاء ربط الحساب: ' + error.message });
  }
});

// DELETE /api/employees/:id - Deactivate or Delete employee
router.delete('/:id', verifyToken, requireAdminOrPermission('employees'), requireEmployeeDeleteAction, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await db.getAsync('SELECT * FROM employees WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    // Unlink any user accounts
    await db.runAsync('UPDATE users SET employee_id = NULL WHERE employee_id = ?', [id]);

    // Check if there are recorded commissions, advances or deductions
    const commCount = await db.getAsync('SELECT COUNT(*) as c FROM employee_commissions WHERE employee_id = ?', [id]);
    const advCount = await db.getAsync('SELECT COUNT(*) as c FROM employee_advances WHERE employee_id = ?', [id]);
    const dedCount = await db.getAsync('SELECT COUNT(*) as c FROM employee_deductions WHERE employee_id = ?', [id]);
    
    if ((commCount && commCount.c > 0) || (advCount && advCount.c > 0) || (dedCount && dedCount.c > 0)) {
      // Soft delete to preserve financial ledger
      await db.runAsync("UPDATE employees SET status = 'inactive' WHERE id = ?", [id]);
      return res.json({
        success: true,
        message: `تم تعطيل حساب الموظف (${existing.name}) وفك ارتباط حساباته مع الاحتفاظ بسجل معاملاته التاريخية`
      });
    }

    await db.runAsync('DELETE FROM employee_leaves WHERE employee_id = ?', [id]);
    await db.runAsync('DELETE FROM employees WHERE id = ?', [id]);
    res.json({ success: true, message: `تم حذف الموظف (${existing.name}) بنجاح` });
  } catch (error) {
    console.error('Error deleting employee:', error);
    res.status(500).json({ success: false, message: 'خطأ في حذف الموظف: ' + error.message });
  }
});

// ============================================================================
// ADVANCE REQUESTS (طلبات السلف لكافة الحسابات)
// ============================================================================
// Submit an advance request (All authenticated users)
router.post('/advance-requests', verifyToken, async (req, res) => {
  try {
    const { requested_amount, reason = '', preferred_payment_method = 'cash' } = req.body;
    const numAmount = Number(requested_amount);
    if (!numAmount || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'مبلغ السلفة المطلوب يجب أن يكون أكبر من الصفر' });
    }

    const user = await db.getAsync('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const emp = await getOrCreateEmployeeForUser(user);
    const empId = emp ? emp.id : (user ? user.employee_id : null);
    const userName = user?.name || emp?.name || 'موظف';

    const ins = await db.runAsync(`
      INSERT INTO employee_advance_requests
      (user_id, employee_id, user_name, requested_amount, reason, preferred_payment_method, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP)
    `, [req.user.id, empId, userName, numAmount, reason.trim(), preferred_payment_method]);

    const reqId = ins.lastID;

    // Create entry in manager_action_requests
    const title = `طلب سلفة مالية للموظف (${userName}) بقيمة ${numAmount.toLocaleString()} ج.م`;
    await db.runAsync(`
      INSERT INTO manager_action_requests
      (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, old_values, new_values, created_at)
      VALUES (?, ?, ?, 'employee_advance', 'employee_advance_request', ?, ?, ?, 'pending', ?, ?, CURRENT_TIMESTAMP)
    `, [
      req.user.id,
      userName,
      req.user.role || 'employee',
      String(reqId),
      title,
      reason.trim(),
      JSON.stringify({ preferred_payment_method }),
      JSON.stringify({ requested_amount: numAmount, reason: reason.trim() })
    ]);

    const createdReq = await db.getAsync('SELECT * FROM employee_advance_requests WHERE id = ?', [reqId]);

    const io = req.app.get('io');
    if (io) {
      io.emit('new_advance_request', createdReq);
      io.emit('manager-action-request', {
        action_type: 'employee_advance',
        resource_id: String(reqId),
        title,
        user_name: userName
      });
    }

    res.status(201).json({
      success: true,
      message: `تم إرسال طلب سلفة بقيمة ${numAmount} ج.م بنجاح، بانتظار موافقة المدير العام`,
      request: createdReq
    });
  } catch (error) {
    console.error('Error submitting advance request:', error);
    res.status(500).json({ success: false, message: 'خطأ في إرسال طلب السلفة: ' + error.message });
  }
});

// Get current user's advance requests
router.get('/advance-requests/my', verifyToken, async (req, res) => {
  try {
    const requests = await db.allAsync(`
      SELECT ear.*, e.name as employee_real_name
      FROM employee_advance_requests ear
      LEFT JOIN employees e ON ear.employee_id = e.id
      WHERE ear.user_id = ?
      ORDER BY ear.id DESC
    `, [req.user.id]);

    res.json({ success: true, requests });
  } catch (error) {
    console.error('Error fetching my advance requests:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب طلبات السلف: ' + error.message });
  }
});

// Admin: Get all advance requests
router.get('/advance-requests', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { status, limit = 100 } = req.query;
    let sql = `
      SELECT ear.*, e.name as employee_real_name, u.role as user_role
      FROM employee_advance_requests ear
      LEFT JOIN employees e ON ear.employee_id = e.id
      LEFT JOIN users u ON ear.user_id = u.id
      WHERE 1=1
    `;
    const params = [];
    if (status && status !== 'all') {
      sql += ' AND ear.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY ear.id DESC LIMIT ?';
    params.push(Number(limit) || 100);

    const requests = await db.allAsync(sql, params);
    res.json({ success: true, requests });
  } catch (error) {
    console.error('Error fetching all advance requests:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب طلبات السلف: ' + error.message });
  }
});

// Admin: Respond to advance request (Approve / Modify / Reject)
router.post('/advance-requests/:id/respond', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { action, approved_amount, payment_method = 'cash', admin_notes = '' } = req.body;

    const request = await db.getAsync('SELECT * FROM employee_advance_requests WHERE id = ?', [id]);
    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب السلفة غير موجود' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تم البت في هذا الطلب مسبقاً' });
    }

    if (!['approve', 'modify', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: 'إجراء غير صالح' });
    }

    const finalStatus = action === 'reject' ? 'rejected' : (action === 'modify' ? 'modified' : 'approved');
    let finalAmount = Number(request.requested_amount);
    if (action === 'modify') {
      const parsed = parseFloat(approved_amount);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return res.status(400).json({ success: false, message: 'يرجى إدخال مبلغ صحيح للسلفة المعتمدة' });
      }
      finalAmount = parsed;
    } else if (action === 'reject') {
      finalAmount = 0;
      if (!admin_notes.trim()) {
        return res.status(400).json({ success: false, message: 'يرجى توضيح سبب رفض السلفة' });
      }
    } else if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      return res.status(400).json({ success: false, message: 'مبلغ السلفة المطلوبة غير صالح' });
    }

    const selectedMethod = payment_method || request.preferred_payment_method || 'cash';

    const createdAdvance = await db.runInTransaction(async (tx) => {
      const claim = await tx.runAsync(`
        UPDATE employee_advance_requests
        SET status = ?, approved_amount = ?, payment_method = ?, admin_id = ?, admin_name = ?, admin_notes = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `, [finalStatus, finalAmount, selectedMethod, req.user.id, req.user.name || 'المدير العام', admin_notes.trim(), id]);

      if (!claim || claim.changes !== 1) {
        const err = new Error('تم البت في هذا الطلب مسبقاً');
        err.status = 409;
        throw err;
      }

      let createdAdv = null;
      if (finalStatus === 'approved' || finalStatus === 'modified') {
        const emp = await tx.getAsync('SELECT id, name FROM employees WHERE id = ?', [request.employee_id]);
        const empName = emp?.name || request.user_name || 'موظف';

        if (selectedMethod === 'safe') {
          const safeUpd = await tx.runAsync(
            'UPDATE main_safe SET balance = COALESCE(balance, 0) - ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1 AND COALESCE(balance, 0) >= ?',
            [finalAmount, finalAmount]
          );
          if (!safeUpd || safeUpd.changes !== 1) {
            const err = new Error('رصيد الخزنة الرئيسية غير كافٍ لصرف السلفة');
            err.status = 400;
            throw err;
          }
        }

        const advRes = await tx.runAsync(`
          INSERT INTO employee_advances (employee_id, advance_date, amount, reason, status, notes, payment_method)
          VALUES (?, ?, ?, ?, 'deducted', ?, ?)
        `, [
          request.employee_id,
          new Date().toISOString().slice(0, 10),
          finalAmount,
          request.reason || 'سلفة معتمدة بطلب',
          admin_notes.trim() || (finalStatus === 'modified' ? `تم اعتماد ${finalAmount} ج.م من أصل ${request.requested_amount} ج.م` : 'معتمدة من الإدارة'),
          selectedMethod
        ]);

        createdAdv = await tx.getAsync('SELECT * FROM employee_advances WHERE id = ?', [advRes.lastID]);

        const txNum = 'JRN-ADV-' + advRes.lastID;
        await tx.runAsync(`
          INSERT INTO cash_drawer_transactions
          (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
          VALUES (?, 'outflow', 'employee_advance', ?, ?, ?, ?, 'employee_advance', ?, ?, CURRENT_TIMESTAMP)
        `, [
          txNum,
          finalAmount,
          selectedMethod,
          request.user_id || null,
          empName,
          String(advRes.lastID),
          `صرف سلفة معتمدة للموظف: ${empName} (${request.reason || 'سلفة'}) [طريقة الصرف: ${selectedMethod}]`
        ]);
      }

      // Sync status to manager_action_requests (both approved & rejected)
      await tx.runAsync(`
        UPDATE manager_action_requests
        SET status = ?, admin_id = ?, admin_name = ?, admin_notes = ?, modifications = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE action_type = 'employee_advance' AND resource_id = ? AND status = 'pending'
      `, [
        finalStatus,
        req.user.id,
        req.user.name || 'المدير العام',
        admin_notes.trim(),
        JSON.stringify({ approved_amount: finalAmount, payment_method: selectedMethod }),
        String(id)
      ]);

      return createdAdv;
    });

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:employees').to(`user:${request.user_id}`).emit(`advance-request-resolved-${id}`, {
        id,
        status: finalStatus,
        approved_amount: finalAmount,
        payment_method: selectedMethod,
        admin_notes: admin_notes.trim()
      });
      io.to('role:admin').to('perm:employees').emit('advance-requests-updated', { id, status: finalStatus });
      io.to('role:admin').to('perm:employees').emit('employee-advances-updated');
      io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated');
    }

    res.json({
      success: true,
      message: finalStatus === 'rejected' ? 'تم رفض طلب السلفة' : `تم اعتماد صرف السلفة بقيمة ${finalAmount} ج.م عبر (${selectedMethod}) بنجاح`,
      status: finalStatus,
      approved_amount: finalAmount,
      advance: createdAdvance
    });
  } catch (error) {
    console.error('Error responding to advance request:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'خطأ في معالجة طلب السلفة' });
  }
});

// ============================================================================
// SALARY SETTLEMENTS (تقفيل مرتبات الموظفين)
// ============================================================================
// Admin: Get all salary settlements
router.get('/salary-settlements/all', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { month, employee_id, limit = 100 } = req.query;
    let sql = `
      SELECT es.*, e.name as employee_name, e.job_title as employee_job_title
      FROM employee_salary_settlements es
      LEFT JOIN employees e ON es.employee_id = e.id
      WHERE 1=1
    `;
    const params = [];
    if (month) {
      sql += ' AND es.month = ?';
      params.push(month);
    }
    if (employee_id) {
      sql += ' AND es.employee_id = ?';
      params.push(employee_id);
    }
    sql += ' ORDER BY es.id DESC LIMIT ?';
    params.push(Number(limit) || 100);

    const settlements = await db.allAsync(sql, params);
    res.json({ success: true, settlements });
  } catch (error) {
    console.error('Error fetching all salary settlements:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب تقفيل المرتبات: ' + error.message });
  }
});

// Settle salary for an employee
// GET /api/employees/:id/attendance-calendar?month=YYYY-MM
// One entry per calendar day so the manager can review the month before settling the salary.
router.get('/:id/attendance-calendar', verifyToken, requireAdmin, async (req, res) => {
  try {
    const month = String(req.query.month || '').trim() || getCairoTimeData().dateStr.slice(0, 7);
    const bounds = monthBounds(month);
    if (!bounds) {
      return res.status(400).json({ success: false, message: 'صيغة الشهر غير صالحة (المطلوب YYYY-MM)' });
    }

    const employee = await db.getAsync(
      'SELECT id, code, name, basic_salary FROM employees WHERE id = ?',
      [req.params.id]
    );
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const today = getCairoTimeData().dateStr;
    const dateOf = (value) => String(value || '').slice(0, 10);

    const attendanceRows = await db.allAsync(
      `SELECT attendance_date, clock_in, clock_out, late_minutes, overtime_minutes, status
       FROM employee_attendance
       WHERE employee_id = ? AND attendance_date BETWEEN ? AND ?`,
      [employee.id, bounds.start, bounds.end]
    );
    const leaveRows = await db.allAsync(
      `SELECT start_date, end_date, leave_type FROM employee_leaves
       WHERE employee_id = ? AND status = 'approved'
         AND date(start_date) <= date(?) AND date(end_date) >= date(?)`,
      [employee.id, bounds.end, bounds.start]
    );
    const holidayRows = await db.allAsync(
      'SELECT holiday_date, name FROM company_holidays WHERE holiday_date BETWEEN ? AND ?',
      [bounds.start, bounds.end]
    );
    const absenceRows = await db.allAsync(
      `SELECT deduction_date, amount FROM employee_deductions
       WHERE employee_id = ? AND deduction_type = 'absence' AND deduction_date BETWEEN ? AND ?`,
      [employee.id, bounds.start, bounds.end]
    );

    const attendanceByDate = new Map((attendanceRows || []).map((row) => [dateOf(row.attendance_date), row]));
    const holidayByDate = new Map((holidayRows || []).map((row) => [dateOf(row.holiday_date), row.name || 'عيد رسمي']));
    const absenceByDate = new Map((absenceRows || []).map((row) => [dateOf(row.deduction_date), Number(row.amount) || 0]));
    const leaveByDate = new Map();
    for (const leave of leaveRows || []) {
      for (let cursor = dateOf(leave.start_date); cursor <= dateOf(leave.end_date); cursor = addDays(cursor, 1)) {
        if (cursor >= bounds.start && cursor <= bounds.end) {
          leaveByDate.set(cursor, leave.leave_type || 'annual');
        }
      }
    }

    const days = [];
    for (let cursor = bounds.start; cursor <= bounds.end; cursor = addDays(cursor, 1)) {
      const attendance = attendanceByDate.get(cursor);
      const leaveType = leaveByDate.get(cursor);
      const holidayName = holidayByDate.get(cursor);
      const absenceAmount = absenceByDate.get(cursor) || 0;

      let status;
      if (attendance) {
        status = Number(attendance.late_minutes) > 0 ? 'late' : 'present';
      } else if (holidayName) {
        status = 'holiday';
      } else if (leaveType) {
        status = 'leave';
      } else if (cursor > today) {
        status = 'future';
      } else {
        status = 'absent';
      }

      days.push({
        date: cursor,
        status,
        late_minutes: Number(attendance?.late_minutes || 0),
        overtime_minutes: Number(attendance?.overtime_minutes || 0),
        clock_in: attendance?.clock_in || null,
        clock_out: attendance?.clock_out || null,
        leave_type: leaveType || null,
        holiday_name: holidayName || null,
        absence_amount: absenceAmount
      });
    }

    const summary = days.reduce(
      (acc, day) => {
        acc[day.status] = (acc[day.status] || 0) + 1;
        acc.absence_amount += day.absence_amount;
        return acc;
      },
      { present: 0, late: 0, absent: 0, leave: 0, holiday: 0, future: 0, absence_amount: 0 }
    );

    res.json({
      success: true,
      month,
      employee: { id: employee.id, code: employee.code, name: employee.name, basic_salary: Number(employee.basic_salary || 0) },
      days,
      summary
    });
  } catch (err) {
    console.error('Error building attendance calendar:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر بناء تقويم الحضور') });
  }
});

// GET /api/employees/:id/payroll?month=YYYY-MM - server-computed salary breakdown
router.get('/:id/payroll', verifyToken, requireAdmin, async (req, res) => {
  try {
    const month = String(req.query.month || '').trim() || new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ success: false, message: 'صيغة الشهر غير صالحة (المطلوب YYYY-MM)' });
    }

    const payroll = await computePayroll(db, Number(req.params.id), month);
    if (!payroll) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود أو الشهر غير صالح' });
    }

    res.json({ success: true, payroll });
  } catch (err) {
    console.error('Error computing payroll:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر احتساب المرتب') });
  }
});

router.post('/:id/settle-salary', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      month = new Date().toISOString().slice(0, 7),
      basic_salary = 0,
      total_commissions = 0,
      total_advances = 0,
      total_deductions = 0,
      net_salary = 0,
      paid_amount,
      payment_method = 'cash',
      payment_date = new Date().toISOString().slice(0, 10),
      notes = ''
    } = req.body;

    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) {
      return res.status(400).json({ success: false, message: 'صيغة الشهر غير صالحة (المطلوب YYYY-MM)' });
    }

    const employee = await db.getAsync('SELECT id, name FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    // The caller may either type the totals (manual) or ask the server to derive them from
    // the month's commissions, advances and deductions records.
    const useServerCalculation = req.body.use_server_calculation === true;
    let basicNum = Number(basic_salary || 0);
    let commNum = Number(total_commissions || 0);
    let advNum = Number(total_advances || 0);
    let dedNum = Number(total_deductions || 0);

    if (useServerCalculation) {
      const payroll = await computePayroll(db, Number(id), month);
      if (!payroll) {
        return res.status(400).json({ success: false, message: 'تعذر احتساب المرتب لهذا الشهر' });
      }
      basicNum = payroll.basic_salary;
      commNum = payroll.commissions_total;
      advNum = payroll.advances_total;
      dedNum = payroll.deductions_total;
    }
    if (!Number.isFinite(basicNum) || basicNum < 0 ||
        !Number.isFinite(commNum) || commNum < 0 ||
        !Number.isFinite(advNum) || advNum < 0 ||
        !Number.isFinite(dedNum) || dedNum < 0) {
      return res.status(400).json({ success: false, message: 'قيم الراتب أو الاستقطاعات غير صالحة' });
    }

    const computedNet = Math.max(0, Math.round((basicNum + commNum - advNum - dedNum) * 100) / 100);
    const finalPaid = paid_amount != null ? Number(paid_amount) : computedNet;
    if (!Number.isFinite(finalPaid) || finalPaid < 0) {
      return res.status(400).json({ success: false, message: 'المبلغ المصروف غير صالح' });
    }
    const selectedMethod = payment_method || 'cash';

    const existingSettlement = await db.getAsync(
      'SELECT id FROM employee_salary_settlements WHERE employee_id = ? AND month = ?',
      [id, month]
    );
    if (existingSettlement) {
      return res.status(409).json({ success: false, message: `تم تقفيل وصرف راتب هذا الموظف لشهر (${month}) مسبقاً` });
    }

    const createdSettlement = await db.runInTransaction(async (tx) => {
      if (selectedMethod === 'safe' && finalPaid > 0) {
        const safeUpd = await tx.runAsync(
          'UPDATE main_safe SET balance = COALESCE(balance, 0) - ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1 AND COALESCE(balance, 0) >= ?',
          [finalPaid, finalPaid]
        );
        if (!safeUpd || safeUpd.changes !== 1) {
          const err = new Error('رصيد الخزنة الرئيسية غير كافٍ لصرف الراتب');
          err.status = 400;
          throw err;
        }
      }

      const ins = await tx.runAsync(`
        INSERT INTO employee_salary_settlements
        (employee_id, month, basic_salary, total_commissions, total_advances, total_deductions, net_salary, paid_amount, payment_method, payment_date, admin_id, admin_name, notes, calculation_source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `, [
        id,
        month,
        basicNum,
        commNum,
        advNum,
        dedNum,
        computedNet,
        finalPaid,
        selectedMethod,
        payment_date,
        req.user.id,
        req.user.name || 'المدير العام',
        notes.trim(),
        useServerCalculation ? 'server' : 'manual'
      ]);

      const settlementId = ins.lastID;
      const txNum = 'JRN-SAL-' + settlementId;
      await tx.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, 'outflow', 'salary_settlement', ?, ?, ?, ?, 'salary_settlement', ?, ?, CURRENT_TIMESTAMP)
      `, [
        txNum,
        finalPaid,
        selectedMethod,
        req.user.id,
        employee.name,
        String(settlementId),
        `تقفيل وصرف صافي مرتب شهر (${month}) للموظف: ${employee.name} [طريقة الدفع: ${selectedMethod}]`
      ]);

      return tx.getAsync('SELECT * FROM employee_salary_settlements WHERE id = ?', [settlementId]);
    });

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:employees').emit('salary-settled', createdSettlement);
      io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated');
    }

    res.status(201).json({
      success: true,
      message: `تم تقفيل وصرف مرتب شهر (${month}) للموظف (${employee.name}) بقيمة ${finalPaid.toLocaleString()} ج.م بنجاح`,
      settlement: createdSettlement
    });
  } catch (error) {
    console.error('Error settling salary:', error);
    res.status(500).json({ success: false, message: 'خطأ في تقفيل المرتب: ' + error.message });
  }
});

// Get employee's salary settlement history (Admin, HR/Reports permission, or self employee_id)
router.get('/:id/salary-settlements', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const isAdminOrHr = req.user.role === 'admin' ||
      (Array.isArray(req.user.permissions) && (req.user.permissions.includes('employees') || req.user.permissions.includes('reports')));
    const isSelfEmployee = req.user.employee_id && Number(req.user.employee_id) === Number(id);
    if (!isAdminOrHr && !isSelfEmployee) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بالاطلاع على سجل رواتب موظف آخر' });
    }
    const settlements = await db.allAsync(`
      SELECT * FROM employee_salary_settlements 
      WHERE employee_id = ? 
      ORDER BY month DESC, id DESC
    `, [id]);
    res.json({ success: true, settlements });
  } catch (error) {
    console.error('Error fetching employee salary settlements:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل تقفيل المرتبات: ' + error.message });
  }
});

// ============================================================================
// 1. ADVANCES (نظام السلف)
// ============================================================================
router.get('/:id/advances', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { month } = req.query;
    let query = 'SELECT * FROM employee_advances WHERE employee_id = ?';
    const params = [id];

    if (month) {
      query += " AND strftime('%Y-%m', advance_date) = ?";
      params.push(month);
    }
    query += ' ORDER BY advance_date DESC, id DESC';

    const advances = await db.allAsync(query, params);
    const totalAmount = advances.reduce((s, a) => s + (Number(a.amount) || 0), 0);

    res.json({ success: true, advances, total_amount: totalAmount });
  } catch (error) {
    console.error('Error fetching advances:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب سلف الموظف: ' + error.message });
  }
});

// POST /:id/advances - Record advance for employee
router.post('/:id/advances', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, advance_date, reason = '', notes = '', payment_method = 'cash' } = req.body;

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'مبلغ السلفة يجب أن يكون أكبر من الصفر' });
    }

    const employee = await db.getAsync('SELECT id, name FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const dateStr = advance_date || new Date().toISOString().slice(0, 10);
    const selectedMethod = payment_method || 'cash';

    const result = await db.runAsync(`
      INSERT INTO employee_advances (employee_id, advance_date, amount, reason, status, notes, payment_method)
      VALUES (?, ?, ?, ?, 'deducted', ?, ?)
    `, [id, dateStr, numAmount, reason.trim(), notes.trim(), selectedMethod]);

    const advance = await db.getAsync('SELECT * FROM employee_advances WHERE id = ?', [result.lastID]);

    // If payment_method === 'safe', deduct from main_safe
    if (selectedMethod === 'safe') {
      await db.runAsync('UPDATE main_safe SET balance = balance - ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1', [numAmount]);
    }

    // Record outflow in Cash Drawer / Daily Journal
    const txNum = 'JRN-ADV-' + result.lastID;
    await db.runAsync(`
      INSERT INTO cash_drawer_transactions
      (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
      VALUES (?, 'outflow', 'employee_advance', ?, ?, ?, ?, 'employee_advance', ?, ?, ?)
    `, [
      txNum,
      numAmount,
      selectedMethod,
      req.user.id || null,
      employee.name,
      String(result.lastID),
      `صرف سلفة للموظف (${employee.name}): ${reason || 'سلفة'} [طريقة الصرف: ${selectedMethod}]`,
      dateStr ? `${dateStr} 12:00:00` : new Date().toISOString()
    ]);

    const io = req.app.get('io');
    if (io) {
      io.emit('employee-advances-updated');
      io.emit('cash-drawer-updated');
    }

    res.status(201).json({
      success: true,
      message: `تم تسجيل سلفة بقيمة ${numAmount} ج.م للموظف (${employee.name}) بنجاح`,
      advance
    });
  } catch (error) {
    console.error('Error recording advance:', error);
    res.status(500).json({ success: false, message: 'خطأ في تسجيل السلفة: ' + error.message });
  }
});

router.delete('/:id/advances/:advId', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id, advId } = req.params;
    await db.runAsync('DELETE FROM employee_advances WHERE id = ? AND employee_id = ?', [advId, id]);
    res.json({ success: true, message: 'تم حذف السلفة بنجاح' });
  } catch (error) {
    console.error('Error deleting advance:', error);
    res.status(500).json({ success: false, message: 'خطأ في حذف السلفة: ' + error.message });
  }
});

// ============================================================================
// 2. DEDUCTIONS & PENALTIES (الخصومات والجزاءات)
// ============================================================================
router.get('/:id/deductions', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { month } = req.query;
    let query = 'SELECT * FROM employee_deductions WHERE employee_id = ?';
    const params = [id];

    if (month) {
      query += " AND strftime('%Y-%m', deduction_date) = ?";
      params.push(month);
    }
    query += ' ORDER BY deduction_date DESC, id DESC';

    const deductions = await db.allAsync(query, params);
    const totalAmount = deductions.reduce((s, d) => s + (Number(d.amount) || 0), 0);

    res.json({ success: true, deductions, total_amount: totalAmount });
  } catch (error) {
    console.error('Error fetching deductions:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب خصومات الموظف: ' + error.message });
  }
});

router.post('/:id/deductions', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { deduction_date, deduction_type = 'delay', days_deducted = 0, amount, reason, notes = '' } = req.body;

    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'مبلغ الخصم يجب أن يكون أكبر من الصفر' });
    }

    if (!reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: 'سبب الخصم حقل إجباري' });
    }

    const employee = await db.getAsync('SELECT id, name FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const dateStr = deduction_date || new Date().toISOString().slice(0, 10);

    const result = await db.runAsync(`
      INSERT INTO employee_deductions (employee_id, deduction_date, deduction_type, days_deducted, amount, reason, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
      id,
      dateStr,
      deduction_type || 'delay',
      Number(days_deducted) || 0,
      numAmount,
      reason.trim(),
      notes.trim()
    ]);

    const deduction = await db.getAsync('SELECT * FROM employee_deductions WHERE id = ?', [result.lastID]);

    const linkedUsers = await db.allAsync(
      'SELECT id FROM users WHERE employee_id = ? OR name = ?',
      [id, employee.name]
    );
    const io = req.app.get('io');
    if (io) {
      io.emit('employee-deduction-added', {
        employee_id: Number(id),
        employee_name: employee.name,
        user_ids: linkedUsers.map(u => u.id),
        deduction
      });
    }

    res.status(201).json({
      success: true,
      message: `تم تسجيل الخصم بقيمة ${numAmount} ج.م للموظف (${employee.name})`,
      deduction
    });
  } catch (error) {
    console.error('Error recording deduction:', error);
    res.status(500).json({ success: false, message: 'خطأ في تسجيل الخصم: ' + error.message });
  }
});

router.delete('/:id/deductions/:dedId', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id, dedId } = req.params;
    await db.runAsync('DELETE FROM employee_deductions WHERE id = ? AND employee_id = ?', [dedId, id]);
    res.json({ success: true, message: 'تم حذف الخصم بنجاح' });
  } catch (error) {
    console.error('Error deleting deduction:', error);
    res.status(500).json({ success: false, message: 'خطأ في حذف الخصم: ' + error.message });
  }
});

// ============================================================================
// 3. LEAVES & VACATIONS (نظام الإجازات)
// ============================================================================
router.get('/:id/leaves', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const employee = await db.getAsync('SELECT id, name, allowed_leave_days FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const leaves = await db.allAsync(`
      SELECT * FROM employee_leaves
      WHERE employee_id = ?
      ORDER BY start_date DESC, id DESC
    `, [id]);

    const leavesRes = await db.getAsync(`
      SELECT COALESCE(SUM(days_count), 0) as taken
      FROM employee_leaves
      WHERE employee_id = ? AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
    `, [id]);

    const allowed = Number(employee.allowed_leave_days) || 21;
    const taken = Number(leavesRes?.taken || 0);

    res.json({
      success: true,
      leaves,
      summary: {
        allowed_days: allowed,
        used_days: taken,
        remaining_days: Math.max(0, allowed - taken)
      }
    });
  } catch (error) {
    console.error('Error fetching leaves:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب إجازات الموظف: ' + error.message });
  }
});

router.post('/:id/leaves', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { start_date, end_date, days_count, leave_type = 'annual', reason = '', notes = '' } = req.body;

    if (!start_date || !end_date) {
      return res.status(400).json({ success: false, message: 'تاريخ بداية ونهاية الإجازة حقول مطلوبة' });
    }

    const numDays = Number(days_count);
    if (!numDays || numDays <= 0) {
      return res.status(400).json({ success: false, message: 'عدد أيام الإجازة يجب أن يكون أكبر من الصفر' });
    }

    const employee = await db.getAsync('SELECT id, name, allowed_leave_days FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    const result = await db.runAsync(`
      INSERT INTO employee_leaves (employee_id, start_date, end_date, days_count, leave_type, reason, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, 'approved', ?)
    `, [
      id,
      start_date,
      end_date,
      numDays,
      leave_type || 'annual',
      reason.trim(),
      notes.trim()
    ]);

    const leave = await db.getAsync('SELECT * FROM employee_leaves WHERE id = ?', [result.lastID]);

    res.status(201).json({
      success: true,
      message: `تم تسجيل إجازة (${numDays} يوم) للموظف (${employee.name}) بنجاح`,
      leave
    });
  } catch (error) {
    console.error('Error recording leave:', error);
    res.status(500).json({ success: false, message: 'خطأ في تسجيل الإجازة: ' + error.message });
  }
});

router.delete('/:id/leaves/:leaveId', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id, leaveId } = req.params;
    await db.runAsync('DELETE FROM employee_leaves WHERE id = ? AND employee_id = ?', [leaveId, id]);
    res.json({ success: true, message: 'تم إلغاء الإجازة بنجاح' });
  } catch (error) {
    console.error('Error deleting leave:', error);
    res.status(500).json({ success: false, message: 'خطأ في إلغاء الإجازة: ' + error.message });
  }
});

// ============================================================================
// 4. STATEMENTS & PAYROLL CALCULATION (كشف حساب الراتب الشامل)
// ============================================================================
router.get('/:id/statement', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { month, from_date, to_date } = req.query;

    const employee = await db.getAsync('SELECT * FROM employees WHERE id = ?', [id]);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'الموظف غير موجود' });
    }

    // 1. Commissions
    let commDateClause = '';
    const commParams = [id];
    if (month) {
      commDateClause = " AND strftime('%Y-%m', ec.created_at) = ?";
      commParams.push(month);
    } else if (from_date && to_date) {
      commDateClause = " AND date(ec.created_at) BETWEEN ? AND ?";
      commParams.push(from_date, to_date);
    }

    const commissions = await db.allAsync(`
      SELECT ec.*, 
             u.username as user_username, 
             u.name as user_name, 
             u.role as user_role
      FROM employee_commissions ec
      LEFT JOIN users u ON ec.user_id = u.id
      WHERE ec.employee_id = ? ${commDateClause}
      ORDER BY ec.created_at DESC
    `, commParams);

    // 2. Advances
    let advDateClause = '';
    const advParams = [id];
    if (month) {
      advDateClause = " AND strftime('%Y-%m', advance_date) = ?";
      advParams.push(month);
    } else if (from_date && to_date) {
      advDateClause = " AND advance_date BETWEEN ? AND ?";
      advParams.push(from_date, to_date);
    }
    const advances = await db.allAsync(`
      SELECT * FROM employee_advances
      WHERE employee_id = ? ${advDateClause}
      ORDER BY advance_date DESC, id DESC
    `, advParams);

    // 3. Deductions
    let dedDateClause = '';
    const dedParams = [id];
    if (month) {
      dedDateClause = " AND strftime('%Y-%m', deduction_date) = ?";
      dedParams.push(month);
    } else if (from_date && to_date) {
      dedDateClause = " AND deduction_date BETWEEN ? AND ?";
      dedParams.push(from_date, to_date);
    }
    const deductions = await db.allAsync(`
      SELECT * FROM employee_deductions
      WHERE employee_id = ? ${dedDateClause}
      ORDER BY deduction_date DESC, id DESC
    `, dedParams);

    // 4. Leave summary
    const leavesRes = await db.getAsync(`
      SELECT COALESCE(SUM(days_count), 0) as taken
      FROM employee_leaves
      WHERE employee_id = ? AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
    `, [id]);

    const allowedLeaves = Number(employee.allowed_leave_days) || 21;
    const takenLeaves = Number(leavesRes?.taken || 0);

    const linkedAccounts = await db.allAsync(
      'SELECT id, name, username, role, job_title, status FROM users WHERE employee_id = ?',
      [id]
    );

    const totalCommissions = commissions.reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
    const totalAdvances = advances.reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
    const totalDeductions = deductions.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
    const basicSalary = employee.salary_type === 'commission' ? 0 : Number(employee.basic_salary || 0);
    const totalGross = basicSalary + totalCommissions;
    const totalPayable = Math.max(0, totalGross - totalAdvances - totalDeductions);

    res.json({
      success: true,
      employee: {
        ...employee,
        linked_accounts: linkedAccounts
      },
      period: {
        month: month || 'all',
        from_date: from_date || null,
        to_date: to_date || null
      },
      summary: {
        basic_salary: basicSalary,
        total_commissions: totalCommissions,
        total_gross: totalGross,
        total_advances: totalAdvances,
        total_deductions: totalDeductions,
        total_payable: totalPayable,
        commissions_count: commissions.length,
        advances_count: advances.length,
        deductions_count: deductions.length
      },
      leave_balance: {
        allowed_days: allowedLeaves,
        used_days: takenLeaves,
        remaining_days: Math.max(0, allowedLeaves - takenLeaves)
      },
      commissions,
      advances,
      deductions
    });
  } catch (error) {
    console.error('Error fetching employee statement:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب كشف حساب الموظف: ' + error.message });
  }
});

module.exports = router;

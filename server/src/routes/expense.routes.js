const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');
const { isValidAttachmentUri } = require('../utils/securityHelpers');

const requireExpensesAccess = requireAdminOrPermission('expenses', 'partners-accounts');

// Subcategory labels mapping
const SUBCATEGORY_LABELS = {
  // Operational
  rent: 'إيجار المقر والمخازن',
  utilities: 'فواتير الكهرباء والمياه والغاز',
  internet_telecom: 'الإنترنت والاتصالات والهاتف',
  supplies_packaging: 'أدوات ومهمات ومستلزمات تغليف',
  cleaning_hospitality: 'بوفيه وضيافة ونظافة',
  facility_maintenance: 'صيانة المقر والأجهزة',
  marketing_ads: 'دعاية وتسويق وإعلانات',
  other_operational: 'مصروفات تشغيلية متنوعة',

  // Mandatory / Payroll
  basic_salaries: 'رواتب وأجور الموظفين الأساسية',
  employee_advances: 'سلف الموظفين المصروفة',
  sales_commissions: 'عمولات المبيعات والتحصيل',
  overtime_bonuses: 'مكافآت العمل الإضافي المعتمدة',
  insurance_taxes: 'التأمينات والرسوم الإلزامية',
  bonuses_incentives: 'مكافآت وحوافز إدارية',
  other_mandatory: 'مستحقات إلزامية أخرى',

  // Rep Transport
  fuel: 'وقود وبنزين',
  vehicle_maintenance: 'صيانة وإصلاح سيارات/دراجات',
  oil_change: 'تغيير زيوت وشحوم وفلاتر',
  tolls_road_fees: 'كارتات ورسوم طرق وموازين',
  parking: 'مواقف وجراجات وانتظار',
  spare_parts: 'قطع غيار وإطارات',
  license_fees: 'تراخيص وفحص دوري',
  travel_allowance: 'بدلات سفر وانتقال نقدي',
  other_transport: 'مصروفات انتقالات أخرى'
};

// Helper to generate next unique expense number: EXP-YYYYMM-001
async function generateExpenseNumber() {
  const now = new Date();
  const yearMonth = now.toISOString().slice(0, 7).replace('-', '');
  const prefix = `EXP-${yearMonth}-`;
  
  const lastRecord = await db.getAsync(
    `SELECT expense_number FROM expenses WHERE expense_number LIKE ? ORDER BY id DESC LIMIT 1`,
    [`${prefix}%`]
  );

  let nextSeq = 1;
  if (lastRecord && lastRecord.expense_number) {
    const parts = lastRecord.expense_number.split('-');
    const currentSeq = parseInt(parts[2], 10);
    if (!isNaN(currentSeq)) {
      nextSeq = currentSeq + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

// ----------------------------------------------------------------------------
// 1. GET /api/expenses - List, Search & Filter Expenses + Summary KPIs
// ----------------------------------------------------------------------------
router.get('/', verifyToken, requireExpensesAccess, async (req, res) => {
  try {
    const { 
      main_category, 
      sub_category, 
      from_date, 
      to_date, 
      rep_id, 
      search 
    } = req.query;

    let whereClause = '1=1';
    const params = [];

    if (main_category) {
      whereClause += ' AND e.main_category = ?';
      params.push(main_category);
    }

    if (sub_category) {
      whereClause += ' AND e.sub_category = ?';
      params.push(sub_category);
    }

    if (from_date && to_date) {
      whereClause += ' AND date(e.expense_date) >= date(?) AND date(e.expense_date) <= date(?)';
      params.push(from_date, to_date);
    }

    if (rep_id) {
      whereClause += ' AND e.rep_id = ?';
      params.push(rep_id);
    }

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      whereClause += ' AND (e.title LIKE ? OR e.beneficiary_name LIKE ? OR e.expense_number LIKE ? OR e.notes LIKE ?)';
      params.push(q, q, q, q);
    }

    // Fetch expenses list
    const expenses = await db.allAsync(`
      SELECT 
        e.*,
        u_rep.name as rep_name,
        u_rep.phone as rep_phone,
        emp.name as employee_name,
        emp.code as employee_code,
        u_creator.name as created_by_name
      FROM expenses e
      LEFT JOIN users u_rep ON e.rep_id = u_rep.id
      LEFT JOIN employees emp ON e.employee_id = emp.id
      LEFT JOIN users u_creator ON e.created_by = u_creator.id
      WHERE ${whereClause}
      ORDER BY date(e.expense_date) DESC, e.id DESC
    `, params);

    // Date range params for KPIs summary
    const summaryDateClause = (from_date && to_date) ? 'WHERE date(expense_date) >= date(?) AND date(expense_date) <= date(?)' : '';
    const summaryDateParams = (from_date && to_date) ? [from_date, to_date] : [];

    const summary = await db.getAsync(`
      SELECT 
        COUNT(*) as total_count,
        COALESCE(SUM(amount), 0) as total_expenses,
        COALESCE(SUM(CASE WHEN main_category = 'operational' THEN amount ELSE 0 END), 0) as operational_total,
        COALESCE(SUM(CASE WHEN main_category = 'mandatory_payroll' THEN amount ELSE 0 END), 0) as mandatory_payroll_total,
        COALESCE(SUM(CASE WHEN main_category = 'rep_transport' THEN amount ELSE 0 END), 0) as rep_transport_total
      FROM expenses
      ${summaryDateClause}
    `, summaryDateParams);

    // Count pending rep requests
    const pendingReqs = await db.getAsync(`
      SELECT COUNT(*) as count FROM rep_expense_requests WHERE status = 'pending'
    `);

    res.json({
      success: true,
      summary: {
        total_count: summary?.total_count || 0,
        total_expenses: Number(summary?.total_expenses || 0),
        operational_total: Number(summary?.operational_total || 0),
        mandatory_payroll_total: Number(summary?.mandatory_payroll_total || 0),
        rep_transport_total: Number(summary?.rep_transport_total || 0),
        pending_requests_count: pendingReqs?.count || 0
      },
      expenses
    });
  } catch (err) {
    console.error('Error fetching expenses:', err);
    res.status(500).json({ success: false, message: 'فشل في استخراج بيانات المصروفات: ' + err.message });
  }
});

// ----------------------------------------------------------------------------
// 2. GET /api/expenses/tree - Interactive 3-Category Hierarchical Tree
// ----------------------------------------------------------------------------
router.get('/tree', verifyToken, requireExpensesAccess, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;

    let dateClause = '';
    const dateParams = [];
    if (from_date && to_date) {
      dateClause = 'WHERE date(expense_date) >= date(?) AND date(expense_date) <= date(?)';
      dateParams.push(from_date, to_date);
    }

    const rows = await db.allAsync(`
      SELECT 
        main_category,
        sub_category,
        COUNT(*) as count,
        COALESCE(SUM(amount), 0) as total_amount
      FROM expenses
      ${dateClause}
      GROUP BY main_category, sub_category
    `, dateParams);

    // Grouping map
    const branchDefs = [
      {
        id: 'operational',
        name: 'مصروفات تشغيلية',
        description: 'إيجارات، فواتير مرافق، إنترنت، ضيافة، نظافة، ومستلزمات تشغيلية',
        color: 'blue',
        subcategories: [
          'rent', 'utilities', 'internet_telecom', 'supplies_packaging',
          'cleaning_hospitality', 'facility_maintenance', 'marketing_ads', 'other_operational'
        ]
      },
      {
        id: 'mandatory_payroll',
        name: 'مصروفات إلزامية خاصة بمرتبات الموظفين والسلف وغيرها',
        description: 'رواتب أساسية، سلف مستحقة، عمولات، مكافآت إضافي، وتأمينات',
        color: 'purple',
        subcategories: [
          'basic_salaries', 'employee_advances', 'sales_commissions',
          'overtime_bonuses', 'insurance_taxes', 'bonuses_incentives', 'other_mandatory'
        ]
      },
      {
        id: 'rep_transport',
        name: 'مصروفات خاصة بوسائل نقل المناديب من بنزين وصيانة وغيرها',
        description: 'وقود وبنزين، صيانة وإصلاح دراجات وسيارات، زيوت، كارتات ومواقف',
        color: 'emerald',
        subcategories: [
          'fuel', 'vehicle_maintenance', 'oil_change', 'tolls_road_fees',
          'parking', 'spare_parts', 'license_fees', 'travel_allowance', 'other_transport'
        ]
      }
    ];

    let grandTotal = 0;
    const branches = branchDefs.map(branch => {
      let branchTotal = 0;
      let branchCount = 0;

      const subList = branch.subcategories.map(subKey => {
        const found = rows.find(r => r.main_category === branch.id && r.sub_category === subKey);
        const subTotal = found ? Number(found.total_amount) : 0;
        const subCount = found ? found.count : 0;
        branchTotal += subTotal;
        branchCount += subCount;

        return {
          id: subKey,
          label: SUBCATEGORY_LABELS[subKey] || subKey,
          count: subCount,
          total: subTotal
        };
      });

      grandTotal += branchTotal;

      return {
        id: branch.id,
        name: branch.name,
        description: branch.description,
        color: branch.color,
        count: branchCount,
        total: branchTotal,
        subcategories: subList
      };
    });

    // Calculate percentages
    branches.forEach(b => {
      b.percentage = grandTotal > 0 ? Number(((b.total / grandTotal) * 100).toFixed(1)) : 0;
      b.subcategories.forEach(s => {
        s.percentage = b.total > 0 ? Number(((s.total / b.total) * 100).toFixed(1)) : 0;
      });
    });

    res.json({
      success: true,
      grand_total: grandTotal,
      branches
    });
  } catch (err) {
    console.error('Error fetching expenses tree:', err);
    res.status(500).json({ success: false, message: 'فشل في استخراج شجرة المصروفات: ' + err.message });
  }
});

// ----------------------------------------------------------------------------
// 3. POST /api/expenses - Direct Add Expense (Admin / Authorized Staff)
// ----------------------------------------------------------------------------
router.post('/', verifyToken, requireExpensesAccess, async (req, res) => {
  try {
    const {
      main_category,
      sub_category,
      title,
      amount,
      expense_date,
      beneficiary_name = '',
      payment_method = 'cash',
      notes = '',
      attachment_url = null,
      rep_id = null,
      employee_id = null,
      trip_id = null
    } = req.body;

    if (!main_category || !['operational', 'mandatory_payroll', 'rep_transport'].includes(main_category)) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد قسم رئيسي صحيح للمصروف' });
    }

    if (!sub_category || !title || !amount || Number(amount) <= 0) {
      return res.status(400).json({ success: false, message: 'يرجى استيفاء الحقول الإلزامية وتحديد مبلغ صحيح' });
    }
    if (!isValidAttachmentUri(attachment_url)) {
      return res.status(400).json({ success: false, message: 'صيغة المرفق غير صالحة أو حجمه يتجاوز الحد المسموح (8MB)' });
    }

    const dateStr = expense_date || new Date().toISOString().slice(0, 10);
    const expenseNumber = await generateExpenseNumber();

    const insertResult = await db.runAsync(`
      INSERT INTO expenses (
        expense_number, main_category, sub_category, title, amount,
        expense_date, beneficiary_name, payment_method, notes,
        attachment_url, rep_id, employee_id, trip_id, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      expenseNumber, main_category, sub_category, title, Number(amount),
      dateStr, beneficiary_name, payment_method, notes,
      attachment_url, rep_id, employee_id, trip_id, req.user.id
    ]);

    const created = await db.getAsync(`SELECT * FROM expenses WHERE id = ?`, [insertResult.lastID]);

    // Socket notify
    const io = req.app.get('io');
    if (io) {
      io.emit('expense_created', created);
    }

    res.json({
      success: true,
      message: 'تم تسجيل سند المصروف بنجاح',
      expense: created
    });
  } catch (err) {
    console.error('Error creating expense:', err);
    res.status(500).json({ success: false, message: 'فشل في تسجيل المصروف: ' + err.message });
  }
});

// ----------------------------------------------------------------------------
// 4. DELETE /api/expenses/:id - Delete Expense Record (Admin Only)
// ----------------------------------------------------------------------------
router.delete('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const expenseId = req.params.id;
    const existing = await db.getAsync(`SELECT * FROM expenses WHERE id = ?`, [expenseId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'سند المصروف غير موجود' });
    }

    await db.runAsync(`DELETE FROM expenses WHERE id = ?`, [expenseId]);
    // Reverse the cash movement so the drawer does not stay reduced forever.
    await db.runAsync(
      "DELETE FROM cash_drawer_transactions WHERE reference_type = 'expense' AND reference_id = CAST(? AS TEXT)",
      [expenseId]
    );

    const io = req.app.get('io');
    if (io) {
      io.emit('expense_deleted', { id: expenseId });
    }

    res.json({ success: true, message: 'تم حذف سند المصروف بنجاح' });
  } catch (err) {
    console.error('Error deleting expense:', err);
    res.status(500).json({ success: false, message: 'فشل في حذف المصروف: ' + err.message });
  }
});

// ----------------------------------------------------------------------------
// 5. GET /api/expenses/my-requests - Rep's Personal Transport Expense Requests
// ----------------------------------------------------------------------------
router.get('/my-requests', verifyToken, async (req, res) => {
  try {
    const repId = req.user.id;
    const requests = await db.allAsync(`
      SELECT 
        rer.*,
        u_rev.name as reviewer_name
      FROM rep_expense_requests rer
      LEFT JOIN users u_rev ON rer.reviewed_by = u_rev.id
      WHERE rer.rep_id = ?
      ORDER BY rer.id DESC
      LIMIT 100
    `, [repId]);

    const summary = await db.getAsync(`
      SELECT 
        COUNT(*) as total_count,
        COALESCE(SUM(CASE WHEN status IN ('approved', 'adjusted') THEN approved_amount ELSE 0 END), 0) as total_approved_amount,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN requested_amount ELSE 0 END), 0) as total_pending_amount,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending_count,
        COUNT(CASE WHEN status IN ('approved', 'adjusted') THEN 1 END) as approved_count,
        COUNT(CASE WHEN status = 'rejected' THEN 1 END) as rejected_count
      FROM rep_expense_requests
      WHERE rep_id = ?
    `, [repId]);

    res.json({
      success: true,
      summary: {
        total_count: summary?.total_count || 0,
        total_approved_amount: Number(summary?.total_approved_amount || 0),
        total_pending_amount: Number(summary?.total_pending_amount || 0),
        pending_count: summary?.pending_count || 0,
        approved_count: summary?.approved_count || 0,
        rejected_count: summary?.rejected_count || 0
      },
      requests
    });
  } catch (err) {
    console.error('Error fetching rep requests:', err);
    res.status(500).json({ success: false, message: 'فشل في جلب طلبات المصروفات: ' + err.message });
  }
});

// ----------------------------------------------------------------------------
// 6. POST /api/expenses/my-requests - Rep Submits Transportation Expense Request
// ----------------------------------------------------------------------------
router.post('/my-requests', verifyToken, async (req, res) => {
  try {
    const repId = req.user.id;
    const {
      expense_type,
      requested_amount,
      notes,
      attachment_url = null,
      odometer_reading = null,
      trip_id = null
    } = req.body;

    if (!expense_type || !requested_amount || Number(requested_amount) <= 0 || !notes) {
      return res.status(400).json({ 
        success: false, 
        message: 'يرجى تحديد نوع المصروف وقيمته وكتابة بيان وتفاصيل المصروف' 
      });
    }
    if (!isValidAttachmentUri(attachment_url)) {
      return res.status(400).json({ success: false, message: 'صيغة المرفق غير صالحة أو حجمه يتجاوز الحد المسموح (8MB)' });
    }

    const insertResult = await db.runAsync(`
      INSERT INTO rep_expense_requests (
        rep_id, trip_id, expense_type, requested_amount, notes,
        attachment_url, odometer_reading, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    `, [
      repId, trip_id, expense_type, Number(requested_amount), notes,
      attachment_url, odometer_reading ? parseInt(odometer_reading, 10) : null
    ]);

    const created = await db.getAsync(`
      SELECT rer.*, u.name as rep_name, u.phone as rep_phone 
      FROM rep_expense_requests rer
      JOIN users u ON rer.rep_id = u.id
      WHERE rer.id = ?
    `, [insertResult.lastID]);

    // Mirror into manager_action_requests for the Unified Requests Page
    try {
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, old_values, new_values)
        VALUES (?, ?, 'rep', 'rep_expense', 'rep_expense_request', ?, ?, ?, 'pending', ?, ?)
      `, [
        repId,
        created.rep_name || 'مندوب المبيعات',
        String(created.id),
        `طلب مصروف انتقال / وقود (${expense_type}) بقيمة ${(Number(requested_amount) || 0).toLocaleString()} ج.م`,
        notes || '',
        JSON.stringify({ odometer_reading, attachment_url }),
        JSON.stringify({ expense_type, requested_amount: Number(requested_amount) })
      ]);
    } catch (e) {
      console.error('Error mirroring rep expense request to manager_action_requests:', e);
    }

    // Socket notify Admin
    const io = req.app.get('io');
    if (io) {
      io.emit('new_rep_expense_request', {
        id: created.id,
        rep_id: created.rep_id,
        rep_name: created.rep_name,
        expense_type: created.expense_type,
        requested_amount: created.requested_amount,
        notes: created.notes,
        created_at: created.created_at
      });
      io.emit('manager-action-request', {
        action_type: 'rep_expense',
        user_name: created.rep_name || 'مندوب المبيعات',
        resource_title: `طلب مصروف انتقال / وقود (${expense_type}) بقيمة ${(Number(requested_amount) || 0).toLocaleString()} ج.م`,
        reason: notes || '',
        status: 'pending'
      });
    }

    res.json({
      success: true,
      message: 'تم إرسال طلب المصروف بنجاح بانتظار موافقة المدير',
      request: created
    });
  } catch (err) {
    console.error('Error submitting rep expense request:', err);
    res.status(500).json({ success: false, message: 'فشل في إرسال طلب المصروف: ' + err.message });
  }
});

// ----------------------------------------------------------------------------
// 7. GET /api/expenses/rep-requests - Admin List of All Rep Requests
// ----------------------------------------------------------------------------
router.get('/rep-requests', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { status, rep_id, from_date, to_date } = req.query;

    let whereClause = '1=1';
    const params = [];

    if (status && status !== 'all') {
      whereClause += ' AND rer.status = ?';
      params.push(status);
    }

    if (rep_id) {
      whereClause += ' AND rer.rep_id = ?';
      params.push(rep_id);
    }

    if (from_date && to_date) {
      whereClause += ' AND date(rer.created_at) >= date(?) AND date(rer.created_at) <= date(?)';
      params.push(from_date, to_date);
    }

    const requests = await db.allAsync(`
      SELECT 
        rer.*,
        u_rep.name as rep_name,
        u_rep.phone as rep_phone,
        u_rev.name as reviewer_name
      FROM rep_expense_requests rer
      JOIN users u_rep ON rer.rep_id = u_rep.id
      LEFT JOIN users u_rev ON rer.reviewed_by = u_rev.id
      WHERE ${whereClause}
      ORDER BY 
        CASE WHEN rer.status = 'pending' THEN 0 ELSE 1 END,
        rer.id DESC
    `, params);

    const pendingCountRes = await db.getAsync(`
      SELECT COUNT(*) as cnt FROM rep_expense_requests WHERE status = 'pending'
    `);

    res.json({
      success: true,
      pending_count: pendingCountRes?.cnt || 0,
      requests
    });
  } catch (err) {
    console.error('Error fetching admin rep requests:', err);
    res.status(500).json({ success: false, message: 'فشل في استخراج طلبات المناديب: ' + err.message });
  }
});

// ----------------------------------------------------------------------------
// 8. PUT /api/expenses/rep-requests/:id/respond - Admin Decision (Approve / Adjust / Reject)
// ----------------------------------------------------------------------------
router.put('/rep-requests/:id/respond', verifyToken, requireAdmin, async (req, res) => {
  try {
    const requestId = req.params.id;
    const { action, approved_amount, admin_notes = '', payment_method } = req.body;
    const selectedPaymentMethod = payment_method || 'cash';

    if (!['approve', 'adjust', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: 'إجراء غير صحيح (يجب اختيار موافقة، تعديل القيمة، أو رفض)' });
    }

    const request = await db.getAsync(`
      SELECT rer.*, u.name as rep_name 
      FROM rep_expense_requests rer
      JOIN users u ON rer.rep_id = u.id
      WHERE rer.id = ?
    `, [requestId]);

    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب المصروف غير موجود' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تم اتخاذ قرار مسبق بشأن هذا الطلب بالفعل' });
    }

    let finalStatus = 'pending';
    let finalApprovedAmount = 0;

    if (action === 'approve') {
      finalStatus = 'approved';
      finalApprovedAmount = Number(request.requested_amount);
    } else if (action === 'adjust') {
      finalStatus = 'adjusted';
      const adjVal = parseFloat(approved_amount);
      if (isNaN(adjVal) || adjVal <= 0) {
        return res.status(400).json({ success: false, message: 'يرجى إدخال قيمة صحيحة للمبلغ المعتمد المعدل' });
      }
      finalApprovedAmount = adjVal;
    } else if (action === 'reject') {
      finalStatus = 'rejected';
      finalApprovedAmount = 0;
      if (!admin_notes || !admin_notes.trim()) {
        return res.status(400).json({ success: false, message: 'يرجى كتابة سبب الرفض لتوضيحه للمندوب' });
      }
    }

    const reviewedAt = new Date().toISOString();

    const createdExpense = await db.runInTransaction(async (tx) => {
      // 1. Atomically claim pending rep_expense_requests row
      const claim = await tx.runAsync(`
        UPDATE rep_expense_requests 
        SET status = ?, approved_amount = ?, payment_method = ?, admin_notes = ?, reviewed_by = ?, reviewed_at = ?
        WHERE id = ? AND status = 'pending'
      `, [finalStatus, finalApprovedAmount, selectedPaymentMethod, admin_notes, req.user.id, reviewedAt, requestId]);

      if (!claim || claim.changes !== 1) {
        const err = new Error('تم اتخاذ قرار مسبق بشأن هذا الطلب بالفعل');
        err.status = 409;
        throw err;
      }

      let createdExp = null;

      // 2. If approved or adjusted -> Auto-create confirmed expense in Branch 3 (rep_transport)
      if (finalStatus === 'approved' || finalStatus === 'adjusted') {
        const expenseNumber = await generateExpenseNumber();
        const typeLabel = SUBCATEGORY_LABELS[request.expense_type] || 'وسائل نقل';
        const dateStr = reviewedAt.slice(0, 10);
        const title = `مصروف وسائل نقل (${typeLabel}) - المندوب: ${request.rep_name}`;
        
        let fullNotes = `طلب مصروف رقم #${request.id}: ${request.notes}`;
        if (finalStatus === 'adjusted') {
          fullNotes += ` (طلب المندوب ${request.requested_amount} ج.م واعتمد المدير ${finalApprovedAmount} ج.م)`;
        }
        if (admin_notes) {
          fullNotes += ` | ملاحظة المدير: ${admin_notes}`;
        }

        if (selectedPaymentMethod === 'safe') {
          const safeUpd = await tx.runAsync(
            'UPDATE main_safe SET balance = COALESCE(balance, 0) - ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1 AND COALESCE(balance, 0) >= ?',
            [finalApprovedAmount, finalApprovedAmount]
          );
          if (!safeUpd || safeUpd.changes !== 1) {
            const err = new Error('رصيد الخزنة الرئيسية غير كافٍ لصرف المصروف');
            err.status = 400;
            throw err;
          }
        }

        const expRes = await tx.runAsync(`
          INSERT INTO expenses (
            expense_number, main_category, sub_category, title, amount,
            expense_date, beneficiary_name, payment_method, notes,
            attachment_url, rep_id, trip_id, request_id, created_by
          ) VALUES (?, 'rep_transport', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          expenseNumber, request.expense_type, title, finalApprovedAmount,
          dateStr, request.rep_name, selectedPaymentMethod, fullNotes,
          request.attachment_url, request.rep_id, request.trip_id, request.id, req.user.id
        ]);

        createdExp = await tx.getAsync(`SELECT * FROM expenses WHERE id = ?`, [expRes.lastID]);

        await tx.runAsync(`
          INSERT INTO cash_drawer_transactions
          (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes)
          VALUES (?, 'outflow', 'expense', ?, ?, ?, ?, 'expense', ?, ?)
        `, [
          'JRN-EXP-' + expenseNumber,
          finalApprovedAmount,
          selectedPaymentMethod,
          request.rep_id,
          request.rep_name,
          String(expRes.lastID),
          `صرف مصروف معتمد للمندوب (${request.rep_name}): ${request.notes || typeLabel} [طريقة الدفع: ${selectedPaymentMethod}]`
        ]);
      }

      // 3. Always sync manager_action_requests (both approval AND rejection)
      await tx.runAsync(`
        UPDATE manager_action_requests
        SET status = ?, admin_id = ?, admin_name = ?, admin_notes = ?, modifications = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE action_type = 'rep_expense' AND resource_id = ? AND status = 'pending'
      `, [
        finalStatus === 'rejected' ? 'rejected' : (finalStatus === 'adjusted' ? 'modified' : 'approved'),
        req.user.id,
        req.user.name || 'المدير العام',
        admin_notes || '',
        JSON.stringify({ approved_amount: finalApprovedAmount, payment_method: selectedPaymentMethod }),
        String(requestId)
      ]);

      return createdExp;
    });

    // 4. Scoped Socket notify Rep & admin/finance staff
    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:expenses').to(`user:${request.rep_id}`).emit('rep_expense_request_responded', {
        id: request.id,
        rep_id: request.rep_id,
        status: finalStatus,
        requested_amount: request.requested_amount,
        approved_amount: finalApprovedAmount,
        admin_notes,
        reviewed_at: reviewedAt
      });
      if (createdExpense) {
        io.to('role:admin').to('perm:expenses').emit('expense_created', createdExpense);
        io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated');
      }
    }

    res.json({
      success: true,
      message: finalStatus === 'rejected' ? 'تم رفض طلب المصروف' : `تم اعتماد الطلب بقيمة ${finalApprovedAmount} ج.م بنجاح`,
      status: finalStatus,
      approved_amount: finalApprovedAmount,
      expense: createdExpense
    });
  } catch (err) {
    console.error('Error responding to rep expense request:', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'فشل في تسجيل قرار المدير' });
  }
});

module.exports = router;

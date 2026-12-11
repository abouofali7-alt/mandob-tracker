const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('../config/db');
const { safeErrorMessage } = require('../utils/securityHelpers');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const { executeApprovedSafeTransfer } = require('../utils/cashDrawerHelper');
const { syncAllUserRequestsToManagerRequests, processManagerDecision } = require('../utils/actionRequestHelper');

// Simple in-memory rate limiter for admin PIN verification
const pinAttemptTracker = new Map();
const PIN_WINDOW_MS = 15 * 60 * 1000;
const PIN_MAX_FAILURES = 8;

// POST /api/action-requests/request - Non-admin requests manager approval for step-up actions
router.post('/request', verifyToken, async (req, res) => {
  try {
    const { action_type, resource_name, resource_id, resource_title, reason, old_values, new_values } = req.body;

    const validTypes = req.user.role === 'admin'
      ? ['add', 'create', 'edit', 'delete', 'sell_reserved_stock', 'clock_out', 'discount', 'rep_expense', 'leave', 'overtime', 'cash_transfer', 'work_order']
      : ['add', 'create', 'edit', 'delete', 'sell_reserved_stock', 'clock_out'];
    if (!action_type || !validTypes.includes(action_type)) {
      return res.status(400).json({ success: false, message: 'نوع الإجراء غير صالح أو يتطلب إرساله من الشاشة المخصصة له' });
    }
    if (!resource_name) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد العنصر المستهدف' });
    }

    const user = await db.getAsync('SELECT name, role FROM users WHERE id = ?', [req.user.id]);
    const userName = user?.name || req.user.username;
    const userRole = user?.role || req.user.role;

    // Immutability Guard: Reps cannot request ANY edit to delivered/completed maintenance invoices or fees
    if (userRole === 'rep' && action_type === 'edit') {
      const resNameLower = String(resource_name || '').toLowerCase();
      const targetsInvoiceOrMaint = ['invoice', 'فاتور', 'maintenance', 'صيان', 'trip', 'أمر', 'service_fee'].some(k => resNameLower.includes(k));
      if (targetsInvoiceOrMaint && resource_id) {
        const resIdNum = Number(resource_id);
        let lockedMaintenance = false;
        if (resNameLower.includes('invoice') || resNameLower.includes('فاتور')) {
          const invRow = await db.getAsync(
            `SELECT inv.id, inv.trip_id, t.category, t.maintenance_status, t.status as trip_status
             FROM invoices inv
             LEFT JOIN trips t ON t.id = inv.trip_id
             WHERE inv.id = ?`,
            [resIdNum]
          );
          if (invRow && invRow.category === 'maintenance') {
            lockedMaintenance = true;
          }
        } else {
          const tripRow = await db.getAsync(
            `SELECT t.id, t.category, t.maintenance_status, t.status,
                    (SELECT COUNT(*) FROM invoices WHERE trip_id = t.id) as inv_count
             FROM trips t WHERE t.id = ?`,
            [resIdNum]
          );
          if (tripRow && tripRow.category === 'maintenance' && (tripRow.maintenance_status === 'delivered' || ['confirmed', 'settled'].includes(tripRow.status) || Number(tripRow.inv_count) > 0)) {
            lockedMaintenance = true;
          }
        }
        if (lockedMaintenance) {
          return res.status(403).json({
            success: false,
            message: 'محظور: لا يمكن للمندوب طلب أي تعديل على الفاتورة أو سعر الصيانة بعد إتمام العملية والتسليم للعميل'
          });
        }
      }
    }

    // Check if an identical request is already pending
    const existing = await db.getAsync(
      `SELECT id FROM manager_action_requests 
       WHERE user_id = ? AND action_type = ? AND resource_name = ? AND resource_id = ? AND status = 'pending'`,
      [req.user.id, action_type, resource_name, String(resource_id || '')]
    );

    if (existing) {
      return res.json({
        success: true,
        request_id: existing.id,
        status: 'pending',
        message: 'طلبك قيد الانتظار حالياً، بانتظار استجابة المدير العام...'
      });
    }

    const oldStr = old_values ? (typeof old_values === 'string' ? old_values : JSON.stringify(old_values)) : null;
    const newStr = new_values ? (typeof new_values === 'string' ? new_values : JSON.stringify(new_values)) : null;

    const result = await db.runAsync(
      `INSERT INTO manager_action_requests 
       (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, old_values, new_values)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [
        req.user.id,
        userName,
        userRole,
        action_type,
        resource_name,
        String(resource_id || ''),
        resource_title || resource_name,
        reason || '',
        oldStr,
        newStr
      ]
    );

    const requestId = result.lastID;

    const payload = {
      id: requestId,
      user_id: req.user.id,
      user_name: userName,
      user_role: userRole,
      action_type,
      resource_name,
      resource_id: String(resource_id || ''),
      resource_title: resource_title || resource_name,
      reason: reason || '',
      status: 'pending',
      created_at: new Date().toISOString()
    };

    // Emit live WebSocket event strictly to Admins room (fallback safe if socket not joined)
    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').emit('manager-action-request', payload);
      io.to('role:admin').emit('action-request-new', payload);
    }

    res.status(201).json({
      success: true,
      request_id: requestId,
      status: 'pending',
      message: 'تم إرسال طلب الإذن للمدير العام بنجاح، بانتظار الموافقة...',
      request: payload
    });
  } catch (error) {
    console.error('Error creating action request:', error);
    res.status(500).json({ success: false, message: 'فشل في إرسال طلب الإذن' });
  }
});

// GET /api/action-requests - Admin gets full audit log & requests list with filters and statistics
router.get('/', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { status, action_type, search, start_date, end_date, user_id, limit = 200 } = req.query;

    // Automatically sync all latest requests from all subsystems
    await syncAllUserRequestsToManagerRequests();

    let sql = `
      SELECT ar.*, 
             COALESCE(ar.admin_name, u_adm.name, 'المدير العام') as resolved_by_name
      FROM manager_action_requests ar
      LEFT JOIN users u_adm ON ar.admin_id = u_adm.id
      WHERE 1=1
    `;
    const params = [];

    if (status && status !== 'all') {
      sql += ' AND ar.status = ?';
      params.push(status);
    }

    if (action_type && action_type !== 'all') {
      if (action_type === 'add') {
        sql += " AND (ar.action_type IN ('add', 'create'))";
      } else {
        sql += ' AND ar.action_type = ?';
        params.push(action_type);
      }
    }

    if (user_id) {
      sql += ' AND ar.user_id = ?';
      params.push(user_id);
    }

    if (start_date) {
      sql += ' AND date(ar.created_at) >= date(?)';
      params.push(start_date);
    }

    if (end_date) {
      sql += ' AND date(ar.created_at) <= date(?)';
      params.push(end_date);
    }

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      sql += ` AND (
        ar.user_name LIKE ? OR 
        ar.resource_name LIKE ? OR 
        ar.resource_title LIKE ? OR 
        ar.reason LIKE ? OR 
        ar.admin_notes LIKE ? OR
        ar.modifications LIKE ?
      )`;
      params.push(q, q, q, q, q, q);
    }

    sql += ' ORDER BY ar.id DESC LIMIT ?';
    params.push(Number(limit) || 200);

    const requests = await db.allAsync(sql, params);

    // Compute comprehensive statistics across ALL request types
    const statsRows = await db.getAsync(`
      SELECT 
        COUNT(*) as total_count,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_count,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved_count,
        SUM(CASE WHEN status = 'modified' THEN 1 ELSE 0 END) as modified_count,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_count,
        SUM(CASE WHEN action_type IN ('add', 'create') THEN 1 ELSE 0 END) as add_count,
        SUM(CASE WHEN action_type = 'edit' THEN 1 ELSE 0 END) as edit_count,
        SUM(CASE WHEN action_type = 'delete' THEN 1 ELSE 0 END) as delete_count,
        SUM(CASE WHEN action_type = 'discount' THEN 1 ELSE 0 END) as discount_count,
        SUM(CASE WHEN action_type = 'rep_expense' THEN 1 ELSE 0 END) as expense_count,
        SUM(CASE WHEN action_type = 'leave' THEN 1 ELSE 0 END) as leave_count,
        SUM(CASE WHEN action_type = 'overtime' THEN 1 ELSE 0 END) as overtime_count,
        SUM(CASE WHEN action_type = 'cash_transfer' THEN 1 ELSE 0 END) as transfer_count,
        SUM(CASE WHEN action_type = 'sell_reserved_stock' THEN 1 ELSE 0 END) as reserved_stock_count,
        SUM(CASE WHEN action_type = 'clock_out' THEN 1 ELSE 0 END) as clock_out_count
      FROM manager_action_requests
    `);

    res.json({
      success: true,
      requests,
      stats: {
        total: Number(statsRows?.total_count) || 0,
        pending: Number(statsRows?.pending_count) || 0,
        approved: Number(statsRows?.approved_count) || 0,
        modified: Number(statsRows?.modified_count) || 0,
        rejected: Number(statsRows?.rejected_count) || 0,
        add_count: Number(statsRows?.add_count) || 0,
        edit_count: Number(statsRows?.edit_count) || 0,
        delete_count: Number(statsRows?.delete_count) || 0,
        discount_count: Number(statsRows?.discount_count) || 0,
        expense_count: Number(statsRows?.expense_count) || 0,
        leave_count: Number(statsRows?.leave_count) || 0,
        overtime_count: Number(statsRows?.overtime_count) || 0,
        transfer_count: Number(statsRows?.transfer_count) || 0,
        reserved_stock_count: Number(statsRows?.reserved_stock_count) || 0,
        clock_out_count: Number(statsRows?.clock_out_count) || 0
      }
    });
  } catch (error) {
    console.error('Error fetching full audit requests log:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب سجل العمليات والموافقات' });
  }
});

// GET /api/action-requests/pending - Admin gets list of pending action requests
router.get('/pending', verifyToken, requireAdmin, async (req, res) => {
  try {
    const requests = await db.allAsync(
      `SELECT * FROM manager_action_requests WHERE status = 'pending' ORDER BY id DESC`
    );
    res.json({ success: true, requests });
  } catch (error) {
    console.error('Error fetching pending action requests:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب طلبات الإذن المعلقة' });
  }
});

// GET /api/action-requests/status/:id - Check status of a specific action request (Owner or Admin only)
router.get('/status/:id', verifyToken, async (req, res) => {
  try {
    const request = await db.getAsync(
      `SELECT * FROM manager_action_requests WHERE id = ?`,
      [req.params.id]
    );
    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب الإذن غير موجود' });
    }
    if (req.user.role !== 'admin' && Number(request.user_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بالاطلاع على حالة طلب مستخدم آخر' });
    }
    res.json({ success: true, request });
  } catch (error) {
    console.error('Error fetching action request status:', error);
    res.status(500).json({ success: false, message: 'خطأ في جلب حالة الطلب' });
  }
});

// POST /api/action-requests/:id/respond - Admin approves, rejects, or modifies & approves the action
router.post('/:id/respond', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { action, admin_notes, modifications } = req.body; // 'approve' | 'reject' | 'modify'

    const request = await db.getAsync('SELECT * FROM manager_action_requests WHERE id = ?', [id]);
    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب الإذن غير موجود' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تم البت في هذا الطلب مسبقاً' });
    }

    const adminUser = await db.getAsync('SELECT name FROM users WHERE id = ?', [req.user.id]);
    const adminName = adminUser?.name || 'المدير العام';

    let newStatus = 'approved';
    let token = null;

    if (action === 'modify') {
      newStatus = 'modified';
      token = crypto.randomBytes(16).toString('hex');
    } else if (action === 'reject') {
      newStatus = 'rejected';
      token = null;
    } else {
      newStatus = 'approved';
      token = crypto.randomBytes(16).toString('hex');
    }

    const modStr = modifications ? (typeof modifications === 'string' ? modifications : JSON.stringify(modifications)) : null;

    const updateRes = await db.runAsync(
      `UPDATE manager_action_requests 
       SET status = ?, token = ?, admin_id = ?, admin_name = ?, admin_notes = ?, modifications = ?, resolved_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'pending'`,
      [newStatus, token, req.user.id, adminName, admin_notes || '', modStr, id]
    );

    if ((updateRes?.changes || 0) !== 1) {
      return res.status(400).json({ success: false, message: 'تم البت في هذا الطلب مسبقاً' });
    }

    const io = req.app.get('io');

    // Execute corresponding business logic for ANY request type (discount, expense, leave, overtime, cash transfer, invoice completion, etc.)
    try {
      await processManagerDecision({
        request,
        action,
        admin_id: req.user.id,
        admin_name: adminName,
        admin_notes,
        modifications: modStr,
        io
      });
    } catch (decisionErr) {
      // Roll back to pending so the request isn't stuck if commit/validation fails
      await db.runAsync(
        `UPDATE manager_action_requests
         SET status = 'pending', token = NULL, admin_id = NULL, admin_name = NULL, admin_notes = NULL, modifications = NULL, resolved_at = NULL
         WHERE id = ?`,
        [id]
      );
      return res.status(decisionErr.status || 400).json({
        success: false,
        message: decisionErr.message || 'تعذر تنفيذ القرار المالي على الطلب'
      });
    }

    if (io) {
      const publicPayload = {
        id: Number(id),
        status: newStatus,
        action_type: request.action_type,
        resource_name: request.resource_name,
        resource_id: request.resource_id,
        admin_name: adminName,
        admin_notes: admin_notes || '',
        modifications: modStr
      };
      // Send secret approval token strictly to requester's private Socket.IO room
      if (request.user_id) {
        io.to(`user:${request.user_id}`).emit(`action-request-resolved-${id}`, { ...publicPayload, token });
        io.to(`user:${request.user_id}`).emit('manager-action-request-resolved', { ...publicPayload, token });
      }
      io.to('role:admin').emit('manager-action-request-resolved', publicPayload);
      io.to('role:admin').emit('action-request-updated', publicPayload);
    }

    let statusMsg = 'تمت الموافقة ومنح الإذن بنجاح';
    if (newStatus === 'modified') {
      statusMsg = 'تم تعديل الطلب والموافقة عليه بنجاح';
    } else if (newStatus === 'rejected') {
      statusMsg = 'تم رفض طلب الإذن بنجاح';
    }

    res.json({
      success: true,
      message: statusMsg,
      status: newStatus,
      token
    });
  } catch (error) {
    console.error('Error responding to action request:', error);
    res.status(500).json({ success: false, message: 'فشل في تسجيل قرار الإذن' });
  }
});

// POST /api/action-requests/audit-log - Record direct Add/Edit/Delete actions into audit log (Admin only)
router.post('/audit-log', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { action_type, resource_name, resource_id, resource_title, reason, old_values, new_values, admin_notes } = req.body;
    const user = await db.getAsync('SELECT name, role FROM users WHERE id = ?', [req.user.id]);
    const userName = user?.name || req.user.username;
    const userRole = user?.role || req.user.role;

    // Immutability Guard: Reps cannot request ANY edit to delivered/completed maintenance invoices or fees
    if (userRole === 'rep' && action_type === 'edit') {
      const resNameLower = String(resource_name || '').toLowerCase();
      const targetsInvoiceOrMaint = ['invoice', 'فاتور', 'maintenance', 'صيان', 'trip', 'أمر', 'service_fee'].some(k => resNameLower.includes(k));
      if (targetsInvoiceOrMaint && resource_id) {
        const resIdNum = Number(resource_id);
        let lockedMaintenance = false;
        if (resNameLower.includes('invoice') || resNameLower.includes('فاتور')) {
          const invRow = await db.getAsync(
            `SELECT inv.id, inv.trip_id, t.category, t.maintenance_status, t.status as trip_status
             FROM invoices inv
             LEFT JOIN trips t ON t.id = inv.trip_id
             WHERE inv.id = ?`,
            [resIdNum]
          );
          if (invRow && invRow.category === 'maintenance') {
            lockedMaintenance = true;
          }
        } else {
          const tripRow = await db.getAsync(
            `SELECT t.id, t.category, t.maintenance_status, t.status,
                    (SELECT COUNT(*) FROM invoices WHERE trip_id = t.id) as inv_count
             FROM trips t WHERE t.id = ?`,
            [resIdNum]
          );
          if (tripRow && tripRow.category === 'maintenance' && (tripRow.maintenance_status === 'delivered' || ['confirmed', 'settled'].includes(tripRow.status) || Number(tripRow.inv_count) > 0)) {
            lockedMaintenance = true;
          }
        }
        if (lockedMaintenance) {
          return res.status(403).json({
            success: false,
            message: 'محظور: لا يمكن للمندوب طلب أي تعديل على الفاتورة أو سعر الصيانة بعد إتمام العملية والتسليم للعميل'
          });
        }
      }
    }

    const oldStr = old_values ? (typeof old_values === 'string' ? old_values : JSON.stringify(old_values)) : null;
    const newStr = new_values ? (typeof new_values === 'string' ? new_values : JSON.stringify(new_values)) : null;

    const result = await db.runAsync(
      `INSERT INTO manager_action_requests 
       (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, admin_name, admin_notes, old_values, new_values, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        req.user.id,
        userName,
        userRole,
        action_type || 'edit',
        resource_name || 'عام',
        String(resource_id || ''),
        resource_title || resource_name,
        reason || 'تنفيذ مباشر',
        req.user.id,
        userName,
        admin_notes || 'تنفيذ مباشر معتمد',
        oldStr,
        newStr
      ]
    );

    res.status(201).json({ success: true, id: result.lastID });
  } catch (e) {
    res.status(500).json({ success: false, message: safeErrorMessage(e, 'خطأ في معالجة طلب الإجراء') });
  }
});

// POST /api/action-requests/verify-pin - Immediate on-screen PIN/Password override by Manager in person
router.post('/verify-pin', verifyToken, async (req, res) => {
  try {
    const rateKey = `${req.user.id}:${req.ip || 'unknown'}`;
    const now = Date.now();
    const tracker = pinAttemptTracker.get(rateKey);
    if (tracker && now - tracker.firstAt < PIN_WINDOW_MS && tracker.count >= PIN_MAX_FAILURES) {
      return res.status(429).json({
        success: false,
        message: 'تم تجاوز الحد الأقصى لمحاولات إدخال كلمة مرور المدير الخاطئة، يرجى الانتظار 15 دقيقة'
      });
    }

    const { admin_password, action_type, resource_name, resource_id, resource_title } = req.body;
    if (!admin_password) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال كلمة مرور المدير' });
    }

    const allowedPinTypes = ['add', 'create', 'edit', 'delete', 'sell_reserved_stock', 'clock_out'];
    const safeActionType = allowedPinTypes.includes(action_type) ? action_type : 'edit';

    // Find admin users
    const admins = await db.allAsync("SELECT * FROM users WHERE role = 'admin' AND status = 'active'");
    let matchedAdmin = null;

    for (const adm of admins) {
      const match = await bcrypt.compare(admin_password, adm.password_hash);
      if (match) {
        matchedAdmin = adm;
        break;
      }
    }

    if (!matchedAdmin) {
      if (!tracker || now - tracker.firstAt >= PIN_WINDOW_MS) {
        pinAttemptTracker.set(rateKey, { count: 1, firstAt: now });
      } else {
        tracker.count += 1;
      }
      return res.status(401).json({ success: false, message: 'كلمة مرور المدير غير صحيحة، تم رفض التفويض' });
    }

    pinAttemptTracker.delete(rateKey);

    const token = crypto.randomBytes(16).toString('hex');
    const user = await db.getAsync('SELECT name, role FROM users WHERE id = ?', [req.user.id]);

    await db.runAsync(
      `INSERT INTO manager_action_requests 
       (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, token, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'تفويض فوري بكلمة مرور المدير', 'approved', ?, ?, CURRENT_TIMESTAMP)`,
      [
        req.user.id,
        user?.name || req.user.username,
        user?.role || req.user.role,
        safeActionType,
        resource_name || 'general',
        String(resource_id || ''),
        resource_title || '',
        matchedAdmin.id,
        token
      ]
    );

    res.json({
      success: true,
      message: 'تم التحقق من كلمة مرور المدير ومنح الإذن الفوري بنجاح',
      token
    });
  } catch (error) {
    console.error('Error verifying admin pin:', error);
    res.status(500).json({ success: false, message: 'خطأ في التحقق من كلمة مرور المدير' });
  }
});

module.exports = router;

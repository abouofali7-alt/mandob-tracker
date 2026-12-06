const { db } = require('../config/db');
const { executeApprovedSafeTransfer } = require('./cashDrawerHelper');
const { validateAndPrepareRepInvoice, commitRepInvoice } = require('./repInvoiceHelper');

/**
 * Synchronizes all historical and existing user requests from disparate tables
 * (discount_requests, rep_expense_requests, employee_leaves, overtime_requests, safe_transfers)
 * into manager_action_requests so that the Requests Audit page reflects 100% of all user requests.
 */
async function syncAllUserRequestsToManagerRequests() {
  try {
    // 1. Sync Discount Requests
    const unsyncedDiscounts = await db.allAsync(`
      SELECT dr.*, u.name as rep_name, u.role as rep_role, c.name as customer_name
      FROM discount_requests dr
      LEFT JOIN users u ON dr.rep_id = u.id
      LEFT JOIN customers c ON dr.customer_id = c.id
      WHERE NOT EXISTS (
        SELECT 1 FROM manager_action_requests mar
        WHERE mar.action_type = 'discount' AND mar.resource_id = CAST(dr.id AS TEXT)
      )
    `);

    for (const dr of unsyncedDiscounts) {
      const discAmt = dr.requested_discount || dr.requested_value || 0;
      const title = dr.request_type === 'service_fee'
        ? `طلب تعديل سعر صيانة/خدمة بقيمة ${dr.requested_value || 0} ج.م`
        : `طلب خصم بقيمة ${discAmt.toLocaleString()} ج.م على فاتورة (${dr.customer_name || 'عميل'})`;

      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, admin_name, admin_notes, modifications, old_values, new_values, created_at, resolved_at)
        VALUES (?, ?, ?, 'discount', 'discount_request', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        dr.rep_id || null,
        dr.rep_name || 'مندوب المبيعات',
        dr.rep_role || 'rep',
        String(dr.id),
        title,
        dr.reason || '',
        dr.status || 'pending',
        dr.admin_id || null,
        dr.admin_id ? 'المدير العام' : null,
        dr.admin_notes || '',
        dr.approved_discount != null ? JSON.stringify({ approved_discount: dr.approved_discount, approved_value: dr.approved_value }) : null,
        JSON.stringify({ subtotal: dr.subtotal, old_value: dr.old_value, customer_name: dr.customer_name }),
        JSON.stringify({ requested_discount: dr.requested_discount, requested_value: dr.requested_value }),
        dr.created_at || new Date().toISOString(),
        dr.updated_at || (dr.status !== 'pending' ? dr.created_at : null)
      ]);
    }

    // 2. Sync Rep Expense Requests
    const unsyncedExpenses = await db.allAsync(`
      SELECT er.*, u.name as rep_name, u.role as rep_role
      FROM rep_expense_requests er
      LEFT JOIN users u ON er.rep_id = u.id
      WHERE NOT EXISTS (
        SELECT 1 FROM manager_action_requests mar
        WHERE mar.action_type = 'rep_expense' AND mar.resource_id = CAST(er.id AS TEXT)
      )
    `);

    for (const er of unsyncedExpenses) {
      const title = `طلب مصروف انتقال / وقود (${er.expense_type || 'نثريات'}) بقيمة ${(er.requested_amount || 0).toLocaleString()} ج.م`;
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, admin_name, admin_notes, modifications, old_values, new_values, created_at, resolved_at)
        VALUES (?, ?, ?, 'rep_expense', 'rep_expense_request', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        er.rep_id || null,
        er.rep_name || 'مندوب المبيعات',
        er.rep_role || 'rep',
        String(er.id),
        title,
        er.notes || '',
        er.status || 'pending',
        er.reviewed_by || null,
        er.reviewed_by ? 'المدير العام' : null,
        er.admin_notes || '',
        er.approved_amount != null ? JSON.stringify({ approved_amount: er.approved_amount }) : null,
        JSON.stringify({ odometer_reading: er.odometer_reading, attachment_url: er.attachment_url }),
        JSON.stringify({ expense_type: er.expense_type, requested_amount: er.requested_amount }),
        er.created_at || new Date().toISOString(),
        er.reviewed_at || (er.status !== 'pending' ? er.created_at : null)
      ]);
    }

    // 3. Sync Employee Leaves
    const unsyncedLeaves = await db.allAsync(`
      SELECT el.*, COALESCE(u.name, emp.name, 'موظف') as employee_name, COALESCE(u.role, 'employee') as employee_role
      FROM employee_leaves el
      LEFT JOIN users u ON el.user_id = u.id
      LEFT JOIN employees emp ON el.employee_id = emp.id
      WHERE NOT EXISTS (
        SELECT 1 FROM manager_action_requests mar
        WHERE mar.action_type = 'leave' AND mar.resource_id = CAST(el.id AS TEXT)
      )
    `);

    for (const el of unsyncedLeaves) {
      const title = `طلب إجازة (${el.leave_type || 'اعتيادية'}) لمدة ${el.days_count || 1} يوم من ${el.start_date} إلى ${el.end_date}`;
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, admin_name, admin_notes, old_values, new_values, created_at, resolved_at)
        VALUES (?, ?, ?, 'leave', 'employee_leave', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        el.user_id || el.employee_id || null,
        el.employee_name || 'موظف',
        el.employee_role || 'employee',
        String(el.id),
        title,
        el.reason || el.notes || '',
        el.status || 'pending',
        el.reviewed_by || null,
        el.reviewed_by ? 'المدير العام' : null,
        el.admin_notes || '',
        JSON.stringify({ start_date: el.start_date, end_date: el.end_date }),
        JSON.stringify({ days_count: el.days_count, leave_type: el.leave_type }),
        el.created_at || new Date().toISOString(),
        el.reviewed_at || (el.status !== 'pending' ? el.created_at : null)
      ]);
    }

    // 4. Sync Overtime Requests
    const unsyncedOvertime = await db.allAsync(`
      SELECT otr.*, u.name as user_name, u.role as user_role
      FROM overtime_requests otr
      LEFT JOIN users u ON otr.user_id = u.id
      WHERE NOT EXISTS (
        SELECT 1 FROM manager_action_requests mar
        WHERE mar.action_type = 'overtime' AND mar.resource_id = CAST(otr.id AS TEXT)
      )
    `);

    for (const otr of unsyncedOvertime) {
      const title = `طلب وقت إضافي لتاريخ ${otr.request_date || new Date().toISOString().slice(0, 10)}`;
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, admin_name, admin_notes, modifications, new_values, created_at, resolved_at)
        VALUES (?, ?, ?, 'overtime', 'overtime_request', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        otr.user_id || null,
        otr.user_name || 'موظف',
        otr.user_role || 'employee',
        String(otr.id),
        title,
        otr.reason || '',
        otr.status || 'pending',
        otr.reviewed_by || null,
        otr.reviewed_by ? 'المدير العام' : null,
        otr.admin_notes || '',
        otr.approved_hours ? JSON.stringify({ approved_hours: otr.approved_hours, expires_at: otr.expires_at }) : null,
        JSON.stringify({ request_date: otr.request_date, approved_hours: otr.approved_hours }),
        otr.created_at || new Date().toISOString(),
        otr.reviewed_at || (otr.status !== 'pending' ? otr.created_at : null)
      ]);
    }

    // 5. Sync Safe Transfers (Cashier to Safe or Safe to Drawer)
    const unsyncedTransfers = await db.allAsync(`
      SELECT st.*
      FROM safe_transfers st
      WHERE st.requested_by_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM manager_action_requests mar
          WHERE mar.action_type = 'cash_transfer' AND mar.resource_id = CAST(st.id AS TEXT)
        )
    `);

    for (const st of unsyncedTransfers) {
      const title = st.transfer_direction === 'drawer_to_safe'
        ? `طلب توريد نقدية من الدرج إلى الخزنة بقيمة ${(st.amount || 0).toLocaleString()} ج.م`
        : `طلب صرف عهدة نقدية من الخزنة إلى الدرج بقيمة ${(st.amount || 0).toLocaleString()} ج.م`;

      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, admin_name, admin_notes, modifications, old_values, new_values, created_at, resolved_at)
        VALUES (?, ?, 'cashier', 'cash_transfer', 'safe_transfer', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        st.requested_by_id || null,
        st.requested_by_name || 'كاشير',
        String(st.id),
        title,
        st.notes || '',
        st.status || 'pending',
        st.approved_by_id || null,
        st.approved_by_name || (st.approved_by_id ? 'المدير العام' : null),
        st.rejection_reason || st.notes || '',
        st.approved_amount ? JSON.stringify({ approved_amount: st.approved_amount }) : null,
        JSON.stringify({ direction: st.transfer_direction, payment_method: st.payment_method }),
        JSON.stringify({ amount: st.amount, approved_amount: st.approved_amount }),
        st.created_at || new Date().toISOString(),
        st.resolved_at || (st.status !== 'pending' ? st.created_at : null)
      ]);
    }

    // 6. Sync Employee Advance Requests
    const unsyncedAdvanceRequests = await db.allAsync(`
      SELECT ear.*, COALESCE(u.name, ear.user_name, 'موظف') as employee_name, COALESCE(u.role, 'employee') as employee_role
      FROM employee_advance_requests ear
      LEFT JOIN users u ON ear.user_id = u.id
      WHERE NOT EXISTS (
        SELECT 1 FROM manager_action_requests mar
        WHERE mar.action_type = 'employee_advance' AND mar.resource_id = CAST(ear.id AS TEXT)
      )
    `);

    for (const ear of unsyncedAdvanceRequests) {
      const title = `طلب سلفة مالية للموظف (${ear.employee_name}) بقيمة ${(ear.requested_amount || 0).toLocaleString()} ج.م`;
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, admin_id, admin_name, admin_notes, modifications, old_values, new_values, created_at, resolved_at)
        VALUES (?, ?, ?, 'employee_advance', 'employee_advance_request', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        ear.user_id || null,
        ear.employee_name || 'موظف',
        ear.employee_role || 'employee',
        String(ear.id),
        title,
        ear.reason || '',
        ear.status || 'pending',
        ear.admin_id || null,
        ear.admin_name || (ear.admin_id ? 'المدير العام' : null),
        ear.admin_notes || '',
        ear.approved_amount != null ? JSON.stringify({ approved_amount: ear.approved_amount, payment_method: ear.payment_method }) : null,
        JSON.stringify({ preferred_payment_method: ear.preferred_payment_method }),
        JSON.stringify({ requested_amount: ear.requested_amount, reason: ear.reason }),
        ear.created_at || new Date().toISOString(),
        ear.resolved_at || (ear.status !== 'pending' ? ear.created_at : null)
      ]);
    }
  } catch (err) {
    console.error('Error syncing all user requests to manager_action_requests:', err);
  }
}

/**
 * Handles the business logic execution for any request type when the manager decides
 * (Approve / Modify & Approve / Reject) from the Unified Requests Center.
 */
async function processManagerDecision({ request, action, admin_id, admin_name, admin_notes, modifications, io }) {
  const resourceId = request.resource_id;
  const numResourceId = Number(resourceId);

  // 1. DISCOUNT REQUESTS
  if (request.action_type === 'discount' || request.resource_name === 'discount_request') {
    const dr = await db.getAsync('SELECT * FROM discount_requests WHERE id = ?', [numResourceId]);
    if (dr) {
      let finalStatus = action === 'reject' ? 'rejected' : (action === 'modify' ? 'modified' : 'approved');
      let approvedDiscount = Number(dr.requested_discount || 0);
      let approvedValue = Number(dr.requested_value || 0);

      if (action === 'modify' && modifications) {
        try {
          const modObj = typeof modifications === 'string' ? JSON.parse(modifications) : modifications;
          if (modObj.approved_discount != null) approvedDiscount = parseFloat(modObj.approved_discount);
          else if (!isNaN(parseFloat(modifications))) approvedDiscount = parseFloat(modifications);
          
          if (modObj.approved_value != null) approvedValue = parseFloat(modObj.approved_value);
          else if (!isNaN(parseFloat(modifications))) approvedValue = parseFloat(modifications);
        } catch (e) {
          if (!isNaN(parseFloat(modifications))) {
            approvedDiscount = parseFloat(modifications);
            approvedValue = parseFloat(modifications);
          }
        }
      } else if (action === 'reject') {
        approvedDiscount = 0;
      }

      if (!Number.isFinite(approvedDiscount) || approvedDiscount < 0 || !Number.isFinite(approvedValue) || approvedValue < 0) {
        approvedDiscount = 0;
        approvedValue = Math.max(0, Number(dr.requested_value || 0));
      }

      const claimed = await db.runInTransaction(async (tx) => {
        const upd = await tx.runAsync(`
          UPDATE discount_requests 
          SET status = ?, approved_discount = ?, approved_value = ?, admin_id = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `, [finalStatus, approvedDiscount, approvedValue, admin_id, admin_notes || '', numResourceId]);
        if (!upd || upd.changes !== 1) return false;

        if (dr.request_type === 'service_fee' && dr.trip_id && (finalStatus === 'approved' || finalStatus === 'modified')) {
          await tx.runAsync('UPDATE trips SET service_fee = ? WHERE id = ?', [approvedValue, dr.trip_id]);
        }
        return true;
      });

      if (claimed && io) {
        io.to('role:admin').to('perm:sales').to('perm:work-plan').to(`user:${dr.rep_id}`).emit(`discount-request-resolved-${numResourceId}`, {
          id: numResourceId,
          status: finalStatus,
          approved_discount: approvedDiscount,
          approved_value: approvedValue,
          admin_notes: admin_notes || ''
        });
        io.to('role:admin').to('perm:sales').to('perm:work-plan').emit('discount-requests-updated', { id: numResourceId, status: finalStatus });
      }
    }
  }

  // 2. REP EXPENSE REQUESTS
  else if (request.action_type === 'rep_expense' || request.resource_name === 'rep_expense_request') {
    const er = await db.getAsync('SELECT * FROM rep_expense_requests WHERE id = ?', [numResourceId]);
    if (er) {
      let finalStatus = action === 'reject' ? 'rejected' : (action === 'modify' ? 'modified' : 'approved');
      let approvedAmount = Number(er.requested_amount || 0);
      let paymentMethod = er.payment_method || 'cash';

      if (modifications) {
        try {
          const modObj = typeof modifications === 'string' ? JSON.parse(modifications) : modifications;
          if (modObj.approved_amount != null) approvedAmount = parseFloat(modObj.approved_amount);
          else if (!isNaN(parseFloat(modifications))) approvedAmount = parseFloat(modifications);
          if (modObj.payment_method) paymentMethod = modObj.payment_method;
        } catch (e) {
          if (!isNaN(parseFloat(modifications))) approvedAmount = parseFloat(modifications);
        }
      }

      if (finalStatus !== 'rejected' && (!Number.isFinite(approvedAmount) || approvedAmount <= 0)) {
        const err = new Error('مبلغ المصروف المعتمد غير صالح');
        err.status = 400;
        throw err;
      }

      const claimed = await db.runInTransaction(async (tx) => {
        const upd = await tx.runAsync(`
          UPDATE rep_expense_requests 
          SET status = ?, approved_amount = ?, payment_method = ?, admin_notes = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `, [finalStatus, action === 'reject' ? 0 : approvedAmount, paymentMethod, admin_notes || '', admin_id, numResourceId]);
        if (!upd || upd.changes !== 1) return false;

        if (finalStatus === 'approved' || finalStatus === 'modified') {
          const yearMonth = new Date().toISOString().slice(0, 7).replace('-', '');
          const lastRec = await tx.getAsync(`SELECT expense_number FROM expenses WHERE expense_number LIKE ? ORDER BY id DESC LIMIT 1`, [`EXP-${yearMonth}-%`]);
          let nextSeq = 1;
          if (lastRec && lastRec.expense_number) {
            const parts = lastRec.expense_number.split('-');
            const seq = parseInt(parts[2], 10);
            if (!isNaN(seq)) nextSeq = seq + 1;
          }
          const expNum = `EXP-${yearMonth}-${String(nextSeq).padStart(3, '0')}`;

          const rep = await tx.getAsync('SELECT name FROM users WHERE id = ?', [er.rep_id]);
          const repName = rep?.name || 'مندوب';

          if (paymentMethod === 'safe') {
            const safeUpd = await tx.runAsync(
              'UPDATE main_safe SET balance = COALESCE(balance, 0) - ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1 AND COALESCE(balance, 0) >= ?',
              [approvedAmount, approvedAmount]
            );
            if (!safeUpd || safeUpd.changes !== 1) {
              const err = new Error('رصيد الخزنة الرئيسية غير كافٍ لصرف المصروف');
              err.status = 400;
              throw err;
            }
          }

          const insExp = await tx.runAsync(`
            INSERT INTO expenses (
              expense_number, main_category, sub_category, title,
              amount, expense_date, beneficiary_name, payment_method, notes, rep_id, trip_id,
              request_id, created_by, created_at
            ) VALUES (?, 'rep_transport', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `, [
            expNum,
            er.expense_type || 'fuel',
            `مصروف انتقال (${er.expense_type}) - المندوب: ${repName}`,
            approvedAmount,
            new Date().toISOString().slice(0, 10),
            repName,
            paymentMethod,
            er.notes ? `${er.notes} (معتمد: ${admin_notes || 'موافقة الإدارة'})` : (admin_notes || 'معتمد من الإدارة'),
            er.rep_id,
            er.trip_id,
            er.id,
            admin_id
          ]);

          await tx.runAsync(`
            INSERT INTO cash_drawer_transactions
            (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes)
            VALUES (?, 'outflow', 'expense', ?, ?, ?, ?, 'expense', ?, ?)
          `, [
            'JRN-EXP-' + expNum,
            approvedAmount,
            paymentMethod,
            er.rep_id,
            repName,
            String(insExp.lastID),
            `صرف مصروف معتمد للمندوب (${repName}): ${er.notes || er.expense_type} [طريقة الدفع: ${paymentMethod}]`
          ]);
        }

        return true;
      });

      if (claimed && io) {
        io.to('role:admin').to('perm:expenses').to(`user:${er.rep_id}`).emit('rep_expense_resolved', {
          id: numResourceId, status: finalStatus, approved_amount: approvedAmount, payment_method: paymentMethod
        });
        io.to('role:admin').to('perm:expenses').emit('expenses_updated');
        io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated');
      }
    }
  }

  // 3. EMPLOYEE LEAVE REQUESTS
  else if (request.action_type === 'leave' || request.resource_name === 'employee_leave') {
    const el = await db.getAsync('SELECT * FROM employee_leaves WHERE id = ?', [numResourceId]);
    if (el) {
      const finalStatus = action === 'reject' ? 'rejected' : 'approved';
      const upd = await db.runAsync(`
        UPDATE employee_leaves 
        SET status = ?, admin_notes = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `, [finalStatus, admin_notes || '', admin_id, numResourceId]);

      if (upd && upd.changes === 1 && io) {
        io.to('role:admin').to('perm:employees').to(`user:${el.user_id}`).emit('leave_request_resolved', { id: numResourceId, status: finalStatus, admin_notes });
        io.to('role:admin').to('perm:employees').emit('employee_leaves_updated');
      }
    }
  }

  // 4. OVERTIME REQUESTS
  else if (request.action_type === 'overtime' || request.resource_name === 'overtime_request') {
    const otr = await db.getAsync('SELECT * FROM overtime_requests WHERE id = ?', [numResourceId]);
    if (otr) {
      const finalStatus = action === 'reject' ? 'rejected' : 'approved';
      let hours = 2;
      if (modifications) {
        try {
          const mObj = typeof modifications === 'string' ? JSON.parse(modifications) : modifications;
          if (mObj.approved_hours != null) hours = parseFloat(mObj.approved_hours);
          else if (!isNaN(parseFloat(modifications))) hours = parseFloat(modifications);
        } catch (e) {
          if (!isNaN(parseFloat(modifications))) hours = parseFloat(modifications);
        }
      }
      if (!Number.isFinite(hours) || hours <= 0) hours = 2;

      let expiresAt = null;
      if (finalStatus === 'approved') {
        const expDate = new Date();
        expDate.setHours(expDate.getHours() + Math.ceil(hours));
        expiresAt = expDate.toISOString().replace('T', ' ').slice(0, 19);
      }

      const upd = await db.runAsync(`
        UPDATE overtime_requests 
        SET status = ?, approved_hours = ?, expires_at = ?, admin_notes = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `, [finalStatus, finalStatus === 'approved' ? hours : 0, expiresAt, admin_notes || '', admin_id, numResourceId]);

      if (upd && upd.changes === 1 && io) {
        io.to('role:admin').to('perm:employees').to(`user:${otr.user_id}`).emit('overtime_request_resolved', { id: numResourceId, status: finalStatus, approved_hours: hours });
        io.to('role:admin').to('perm:employees').emit('attendance_updated');
      }
    }
  }

  // 5. CASH TRANSFERS (DRAWER <-> SAFE)
  else if (request.action_type === 'cash_transfer' || request.resource_name === 'safe_transfer') {
    if (action === 'approve') {
      await executeApprovedSafeTransfer({
        transferId: numResourceId,
        adminId: admin_id,
        adminName: admin_name,
        adminNotes: admin_notes
      });
    } else if (action === 'modify') {
      let modAmt = null;
      if (modifications) {
        try {
          const mObj = typeof modifications === 'string' ? JSON.parse(modifications) : modifications;
          if (mObj.approved_amount != null) modAmt = parseFloat(mObj.approved_amount);
          else if (!isNaN(parseFloat(modifications))) modAmt = parseFloat(modifications);
        } catch (e) {
          if (!isNaN(parseFloat(modifications))) modAmt = parseFloat(modifications);
        }
      }
      await executeApprovedSafeTransfer({
        transferId: numResourceId,
        approvedAmount: modAmt,
        adminId: admin_id,
        adminName: admin_name,
        adminNotes: admin_notes || `تم تعديل المبلغ واعتماده بقيمة ${modAmt} ج.م`
      });
    } else if (action === 'reject') {
      await db.runAsync(`
        UPDATE safe_transfers 
        SET status = 'rejected', rejection_reason = ?, approved_by_id = ?, approved_by_name = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `, [admin_notes || 'تم رفض طلب التحويل من قبل الإدارة', admin_id, admin_name, numResourceId]);
    }

    if (io) {
      io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated', { transfer_id: numResourceId });
      io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('safe-transfers-updated', { transfer_id: numResourceId });
    }
  }

  // 6. EMPLOYEE ADVANCE REQUESTS
  else if (request.action_type === 'employee_advance' || request.resource_name === 'employee_advance_request') {
    const ear = await db.getAsync('SELECT * FROM employee_advance_requests WHERE id = ?', [numResourceId]);
    if (ear) {
      let finalStatus = action === 'reject' ? 'rejected' : (action === 'modify' ? 'modified' : 'approved');
      let approvedAmount = Number(ear.requested_amount || 0);
      let paymentMethod = ear.preferred_payment_method || 'cash';

      if (modifications) {
        try {
          const modObj = typeof modifications === 'string' ? JSON.parse(modifications) : modifications;
          if (modObj.approved_amount != null) approvedAmount = parseFloat(modObj.approved_amount);
          else if (!isNaN(parseFloat(modifications))) approvedAmount = parseFloat(modifications);
          if (modObj.payment_method) paymentMethod = modObj.payment_method;
        } catch (e) {
          if (!isNaN(parseFloat(modifications))) approvedAmount = parseFloat(modifications);
        }
      }

      if (finalStatus !== 'rejected' && (!Number.isFinite(approvedAmount) || approvedAmount <= 0)) {
        const err = new Error('مبلغ السلفة المعتمد غير صالح');
        err.status = 400;
        throw err;
      }

      const claimed = await db.runInTransaction(async (tx) => {
        const upd = await tx.runAsync(`
          UPDATE employee_advance_requests
          SET status = ?, approved_amount = ?, payment_method = ?, admin_id = ?, admin_name = ?, admin_notes = ?, resolved_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `, [finalStatus, action === 'reject' ? 0 : approvedAmount, paymentMethod, admin_id, admin_name, admin_notes || '', numResourceId]);
        if (!upd || upd.changes !== 1) return false;

        if (finalStatus === 'approved' || finalStatus === 'modified') {
          const emp = await tx.getAsync('SELECT id, name FROM employees WHERE id = ?', [ear.employee_id]);
          const empName = emp?.name || ear.user_name || 'موظف';

          if (paymentMethod === 'safe') {
            const safeUpd = await tx.runAsync(
              'UPDATE main_safe SET balance = COALESCE(balance, 0) - ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1 AND COALESCE(balance, 0) >= ?',
              [approvedAmount, approvedAmount]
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
            ear.employee_id,
            new Date().toISOString().slice(0, 10),
            approvedAmount,
            ear.reason || 'سلفة معتمدة بطلب',
            admin_notes || (finalStatus === 'modified' ? `تم اعتماد ${approvedAmount} ج.م من أصل ${ear.requested_amount} ج.م` : 'معتمدة من الإدارة'),
            paymentMethod
          ]);

          const txNum = 'JRN-ADV-' + advRes.lastID;
          await tx.runAsync(`
            INSERT INTO cash_drawer_transactions
            (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes)
            VALUES (?, 'outflow', 'employee_advance', ?, ?, ?, ?, 'employee_advance', ?, ?)
          `, [
            txNum,
            approvedAmount,
            paymentMethod,
            ear.user_id || null,
            empName,
            String(advRes.lastID),
            `صرف سلفة معتمدة للموظف: ${empName} (${ear.reason || 'سلفة'}) [طريقة الصرف: ${paymentMethod}]`
          ]);
        }

        return true;
      });

      if (claimed && io) {
        io.to('role:admin').to('perm:employees').to(`user:${ear.user_id}`).emit(`advance-request-resolved-${numResourceId}`, {
          id: numResourceId,
          status: finalStatus,
          approved_amount: approvedAmount,
          payment_method: paymentMethod,
          admin_notes: admin_notes || ''
        });
        io.to('role:admin').to('perm:employees').emit('advance-requests-updated', { id: numResourceId, status: finalStatus });
        io.to('role:admin').to('perm:employees').emit('employee-advances-updated');
        io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated');
      }
    }
  }

  // 7. WORK ORDER EXECUTION FROM POS INVOICE
  else if (request.action_type === 'work_order' || request.resource_name === 'work_order_from_invoice') {
    const invId = Number(request.resource_id);
    const nextInvStatus = action === 'reject' ? 'rejected' : 'approved';
    if (invId > 0) {
      await db.runAsync(
        `UPDATE invoices SET work_order_request_status = ? WHERE id = ?`,
        [nextInvStatus, invId]
      );
    }
    if (io) {
      io.to('role:admin').to('perm:work-plan').to('perm:sales').to(`user:${request.user_id}`).emit('work-order-request-responded', {
        request_id: request.id,
        invoice_id: invId,
        status: nextInvStatus,
        admin_name: admin_name || 'المدير العام',
        admin_notes: admin_notes || ''
      });
    }
  }

  // 8. REP MAINTENANCE / WORK-ORDER COMPLETION APPROVAL (opens Rep signature & print screen after Admin confirms)
  else if (request.action_type === 'invoice_completion' || request.resource_name === 'rep_work_order_completion') {
    const nextStatus = action === 'reject' ? 'rejected' : 'approved';
    let committedInvoice = null;

    if (nextStatus === 'approved') {
      let parsedNew = {};
      try {
        parsedNew = request.new_values
          ? (typeof request.new_values === 'string' ? JSON.parse(request.new_values) : request.new_values)
          : {};
      } catch (e) {}

      const repBody = parsedNew.rep_invoice_body || parsedNew;
      const reqUserObj = { id: request.user_id, role: request.user_role || 'rep' };

      const { earlyResponse, prepared } = await validateAndPrepareRepInvoice({
        reqUser: reqUserObj,
        body: repBody
      });

      if (earlyResponse) {
        const err = new Error(earlyResponse.body?.message || 'تعذر اعتماد إتمام العملية لعدم توافر الرصيد أو البيانات');
        err.status = earlyResponse.status || 400;
        throw err;
      }

      committedInvoice = await commitRepInvoice({ prepared, io });

      await db.runAsync(
        `UPDATE manager_action_requests
         SET consumed_at = CURRENT_TIMESTAMP,
             modifications = ?
         WHERE id = ?`,
        [JSON.stringify({ invoice: committedInvoice }), request.id]
      );
    }

    if (io && request.user_id) {
      io.to(`user:${request.user_id}`).emit('rep-invoice-completion-responded', {
        request_id: request.id,
        status: nextStatus,
        invoice: committedInvoice,
        admin_name: admin_name || 'المدير العام',
        admin_notes: admin_notes || ''
      });
    }
  }
}

module.exports = {
  syncAllUserRequestsToManagerRequests,
  processManagerDecision
};

const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// POST /api/discounts/request - Rep requests discount approval for an invoice
router.post('/request', verifyToken, async (req, res) => {
  try {
    const { customer_id, trip_id, subtotal, requested_discount, reason } = req.body;

    const sub = Number(subtotal);
    const disc = Number(requested_discount);

    let targetCustomerId = customer_id ? Number(customer_id) : null;
    if (!targetCustomerId) {
      let walkIn = await db.getAsync("SELECT * FROM customers WHERE name = 'عميل نقدي عام'");
      if (!walkIn) {
        const ins = await db.runAsync(
          "INSERT INTO customers (name, business_name, phone, address, balance) VALUES ('عميل نقدي عام', 'مبيعات نقدية مباشرة', '01000000000', 'المعرض / المحل', 0)"
        );
        walkIn = await db.getAsync('SELECT * FROM customers WHERE id = ?', [ins.lastID]);
      }
      targetCustomerId = walkIn.id;
    }
    if (!sub || sub <= 0) {
      return res.status(400).json({ success: false, message: 'إجمالي الفاتورة غير صالح' });
    }
    if (!disc || disc <= 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال قيمة خصم صحيحة أكبر من الصفر' });
    }
    if (disc > sub) {
      return res.status(400).json({ success: false, message: 'لا يمكن أن تتجاوز قيمة الخصم إجمالي الفاتورة' });
    }

    const customer = await db.getAsync('SELECT name, business_name FROM customers WHERE id = ?', [targetCustomerId]);
    const rep = await db.getAsync('SELECT name, phone FROM users WHERE id = ?', [req.user.id]);

    if (req.user.role === 'rep' && trip_id) {
      const maintTrip = await db.getAsync(
        `SELECT id, category, maintenance_status, status, (SELECT COUNT(*) FROM invoices WHERE trip_id = trips.id) as inv_count
         FROM trips WHERE id = ?`,
        [Number(trip_id)]
      );
      if (maintTrip && maintTrip.category === 'maintenance' && (maintTrip.maintenance_status === 'delivered' || ['confirmed', 'settled'].includes(maintTrip.status) || Number(maintTrip.inv_count) > 0)) {
        return res.status(403).json({
          success: false,
          message: 'محظور: لا يمكن للمندوب طلب تعديل أو خصم على أمر صيانة بعد إتمام الفاتورة والتسليم للعميل'
        });
      }
    }

    const result = await db.runAsync(`
      INSERT INTO discount_requests (
        rep_id, customer_id, trip_id, subtotal, requested_discount, status, reason
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?)
    `, [
      req.user.id,
      targetCustomerId,
      trip_id || null,
      sub,
      disc,
      reason ? reason.trim() : ''
    ]);

    const requestId = result.lastID;

    // Mirror to manager_action_requests for the Unified Requests Page
    try {
      await db.runAsync(`
        INSERT INTO manager_action_requests 
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, old_values, new_values)
        VALUES (?, ?, 'rep', 'discount', 'discount_request', ?, ?, ?, 'pending', ?, ?)
      `, [
        req.user.id,
        rep ? rep.name : 'مندوب المبيعات',
        String(requestId),
        `طلب خصم بقيمة ${disc.toLocaleString()} ج.م على فاتورة (${customer ? customer.name : 'عميل'})`,
        reason || '',
        JSON.stringify({ subtotal: sub, customer_name: customer ? customer.name : '' }),
        JSON.stringify({ requested_discount: disc })
      ]);
    } catch (e) {
      console.error('Error mirroring discount request to manager_action_requests:', e);
    }

    const payload = {
      id: requestId,
      rep_id: req.user.id,
      rep_name: rep ? rep.name : 'المندوب',
      rep_phone: rep ? rep.phone : '',
      customer_id: targetCustomerId,
      customer_name: customer ? customer.name : '',
      business_name: customer ? customer.business_name : '',
      trip_id: trip_id || null,
      subtotal: sub,
      requested_discount: disc,
      reason: reason || '',
      created_at: new Date().toISOString()
    };

    // Emit live notification to Admin via WebSocket
    const io = req.app.get('io');
    if (io) {
      io.emit('new-discount-request', payload);
      io.emit('manager-action-request', {
        action_type: 'discount',
        user_name: rep ? rep.name : 'مندوب المبيعات',
        resource_title: `طلب خصم بقيمة ${disc.toLocaleString()} ج.م على فاتورة (${customer ? customer.name : 'عميل'})`,
        reason: reason || '',
        status: 'pending'
      });
    }

    res.status(201).json({
      success: true,
      request_id: requestId,
      status: 'pending',
      message: 'تم إرسال طلب الخصم للإدارة بنجاح، بانتظار الموافقة...',
      request: payload
    });
  } catch (error) {
    console.error('Error submitting discount request:', error);
    res.status(500).json({ success: false, message: 'خطأ في إرسال طلب الخصم' });
  }
});

// GET /api/discounts/pending - Admin gets list of pending discount requests
router.get('/pending', verifyToken, requireAdmin, async (req, res) => {
  try {
    const requests = await db.allAsync(`
      SELECT dr.*,
             u.name as rep_name, u.phone as rep_phone,
             c.name as customer_name, c.business_name, c.address as customer_address
      FROM discount_requests dr
      JOIN users u ON dr.rep_id = u.id
      JOIN customers c ON dr.customer_id = c.id
      WHERE dr.status = 'pending'
      ORDER BY dr.id DESC
    `);
    res.json({ success: true, requests });
  } catch (error) {
    console.error('Error fetching pending discounts:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب طلبات الخصم المعلقة' });
  }
});

// GET /api/discounts/status/:id - Check status of a specific discount request
router.get('/status/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const request = await db.getAsync(`
      SELECT dr.*, u.name as admin_name
      FROM discount_requests dr
      LEFT JOIN users u ON dr.admin_id = u.id
      WHERE dr.id = ?
    `, [id]);

    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب الخصم غير موجود' });
    }

    if (req.user.role !== 'admin' && Number(request.rep_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بالاطلاع على حالة طلب مستخدم آخر' });
    }

    res.json({ success: true, request });
  } catch (error) {
    console.error('Error checking discount status:', error);
    res.status(500).json({ success: false, message: 'فشل في فحص حالة طلب الخصم' });
  }
});

// POST /api/discounts/:id/respond - Admin approves, modifies, or rejects a discount or service fee change
router.post('/:id/respond', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { action, approved_discount, approved_fee, admin_notes } = req.body;

    const request = await db.getAsync('SELECT * FROM discount_requests WHERE id = ?', [id]);
    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب الخصم / التعديل غير موجود' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تم اتخاذ قرار مسبق بشأن هذا الطلب' });
    }

    const isFeeChange = request.request_type === 'service_fee';
    let newStatus = 'approved';
    let finalApprovedDiscount = request.requested_discount;
    let finalApprovedValue = request.requested_value;

    if (isFeeChange) {
      if (action === 'approve') {
        newStatus = 'approved';
        finalApprovedValue = request.requested_value;
      } else if (action === 'modify') {
        const modFee = Number(approved_fee !== undefined ? approved_fee : approved_discount);
        if (isNaN(modFee) || modFee < 0) {
          return res.status(400).json({ success: false, message: 'قيمة السعر المعدلة غير صالحة' });
        }
        newStatus = 'modified';
        finalApprovedValue = modFee;
      } else if (action === 'reject') {
        newStatus = 'rejected';
        finalApprovedValue = request.old_value;
      } else {
        return res.status(400).json({ success: false, message: 'إجراء غير صالح' });
      }

      // Update trips table if approved or modified
      if (request.trip_id && (newStatus === 'approved' || newStatus === 'modified')) {
        await db.runAsync('UPDATE trips SET service_fee = ? WHERE id = ?', [finalApprovedValue, request.trip_id]);
      }

      await db.runAsync(`
        UPDATE discount_requests
        SET status = ?, approved_value = ?, admin_id = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [newStatus, finalApprovedValue, req.user.id, admin_notes ? admin_notes.trim() : '', id]);
    } else {
      // Standard Invoice Discount
      if (action === 'approve') {
        newStatus = 'approved';
        finalApprovedDiscount = request.requested_discount;
      } else if (action === 'modify') {
        const modAmount = Number(approved_discount);
        if (isNaN(modAmount) || modAmount < 0) {
          return res.status(400).json({ success: false, message: 'قيمة الخصم المعدلة غير صالحة' });
        }
        if (modAmount > request.subtotal) {
          return res.status(400).json({ success: false, message: 'لا يمكن أن يتجاوز الخصم إجمالي الفاتورة' });
        }
        newStatus = 'modified';
        finalApprovedDiscount = modAmount;
      } else if (action === 'reject') {
        newStatus = 'rejected';
        finalApprovedDiscount = 0;
      } else {
        return res.status(400).json({ success: false, message: 'إجراء غير صالح' });
      }

      await db.runAsync(`
        UPDATE discount_requests
        SET status = ?, approved_discount = ?, admin_id = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [newStatus, finalApprovedDiscount, req.user.id, admin_notes ? admin_notes.trim() : '', id]);
    }

    const updatedRequest = await db.getAsync('SELECT * FROM discount_requests WHERE id = ?', [id]);

    // Emit live decision via WebSocket to the rep
    const io = req.app.get('io');
    if (io) {
      const responsePayload = {
        id: Number(id),
        trip_id: request.trip_id,
        request_type: request.request_type || 'discount',
        rep_id: request.rep_id,
        status: newStatus,
        approved_discount: finalApprovedDiscount,
        approved_fee: finalApprovedValue,
        admin_notes: admin_notes || '',
        customer_id: request.customer_id
      };
      io.emit('discount-response', responsePayload);
      io.emit('fee-change-response', responsePayload);
    }

    res.json({
      success: true,
      message: newStatus === 'approved' 
        ? (isFeeChange ? 'تمت الموافقة على سعر الصيانة' : 'تمت الموافقة على كامل الخصم')
        : (newStatus === 'modified' 
            ? (isFeeChange ? 'تم تعديل سعر الصيانة واعتماده' : 'تم تعديل قيمة الخصم واعتمادها')
            : (isFeeChange ? 'تم رفض تعديل سعر الصيانة' : 'تم رفض الخصم')),
      request: updatedRequest
    });
  } catch (error) {
    console.error('Error responding to discount:', error);
    res.status(500).json({ success: false, message: 'فشل في اعتماد القرار' });
  }
});

// POST /api/discounts/:id/cancel - Rep cancels pending request
router.post('/:id/cancel', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const request = await db.getAsync('SELECT * FROM discount_requests WHERE id = ?', [id]);
    if (!request) {
      return res.status(404).json({ success: false, message: 'طلب الخصم غير موجود' });
    }

    if (request.rep_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بإلغاء هذا الطلب' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'لا يمكن إلغاء طلب تم الرد عليه' });
    }

    await db.runAsync("UPDATE discount_requests SET status = 'cancelled' WHERE id = ?", [id]);
    res.json({ success: true, message: 'تم إلغاء طلب الخصم' });
  } catch (error) {
    console.error('Error cancelling discount:', error);
    res.status(500).json({ success: false, message: 'فشل في إلغاء طلب الخصم' });
  }
});

module.exports = router;

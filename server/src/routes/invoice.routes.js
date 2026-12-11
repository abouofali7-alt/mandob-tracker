const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdminOrPermission, requireScopedActionToken } = require('../middleware/auth');
const requireInvoiceEditAction = requireScopedActionToken({ actionTypes: ['edit'], resourceNames: ['فاتورة / حركة مالية', 'invoice'] });
const { isValidRasterImageDataUrl, safeErrorMessage } = require('../utils/securityHelpers');
const { reconcileInvoiceDrawerFlow } = require('../utils/cashDrawerHelper');
const { idempotent } = require('../middleware/idempotency');
const { validateAndPrepareRepInvoice, commitRepInvoice } = require('../utils/repInvoiceHelper');
const {
  validateAndPrepareDirectInvoice,
  commitDirectInvoiceInTx,
  finalizeDirectInvoicePostCommit
} = require('../utils/directInvoiceHelper');

// POST /api/invoices (Rep creates an invoice directly)
router.post('/', verifyToken, idempotent(), async (req, res) => {
  try {
    const { earlyResponse, prepared } = await validateAndPrepareRepInvoice({
      reqUser: req.user,
      body: req.body
    });

    if (earlyResponse) {
      return res.status(earlyResponse.status).json(earlyResponse.body);
    }

    const io = req.app.get('io');
    const completeInvoice = await commitRepInvoice({ prepared, io });

    res.status(201).json({
      success: true,
      message: 'تم إتمام الفاتورة وتحديث العهدة وإرسال البيانات للإدارة بنجاح',
      invoice: completeInvoice
    });
  } catch (err) {
    console.error('Invoice creation error:', err);
    res.status(err.status || 500).json({ success: false, message: safeErrorMessage(err, 'خطأ في إنشاء الفاتورة') });
  }
});

// POST /api/invoices/request-completion (Rep submits Maintenance/Work-Order completion to Admin before signature & print)
router.post('/request-completion', verifyToken, async (req, res) => {
  try {
    const { earlyResponse, prepared } = await validateAndPrepareRepInvoice({
      reqUser: req.user,
      body: req.body,
      requireCustomerSignature: true
    });

    if (earlyResponse) {
      return res.status(earlyResponse.status).json(earlyResponse.body);
    }

    const { trip, customer, rep } = prepared;
    const custDisplay = customer?.business_name || customer?.name || 'عميل';
    const summaryPayload = {
      trip_id: trip.id,
      trip_category: trip.category || 'maintenance',
      customer_id: prepared.customer_id,
      customer_name: customer?.name || '',
      business_name: customer?.business_name || '',
      customer_phone: customer?.phone || '',
      customer_address: prepared.resolvedLocAddress || customer?.address || '',
      rep_id: req.user.id,
      rep_name: rep?.name || req.user.username || 'مندوب',
      device_model: prepared.deviceModel,
      serial_number: prepared.serialNumber,
      technician_notes: prepared.technicianNotes,
      service_fee: prepared.serviceFee,
      selected_services: prepared.serviceDetails,
      items: prepared.validatedItems,
      subtotal: prepared.grossSubtotal,
      discount_amount: prepared.appliedDiscount,
      total_amount: prepared.netTotal,
      payment_method: prepared.paymentMethod,
      payment_status: prepared.normalizedPaymentStatus,
      sale_type: prepared.saleType,
      notes: prepared.notes,
      has_customer_signature: Boolean(prepared.customerSignature),
      customer_signature: prepared.customerSignature
    };

    const requestPayloadJson = JSON.stringify({
      summary: summaryPayload,
      rep_invoice_body: {
        ...req.body,
        trip_id: trip.id,
        customer_id: prepared.customer_id,
        customer_signature: prepared.customerSignature
      }
    });

    const reqTitle = `تأكيد إتمام ${prepared.hasService ? 'صيانة / عملية' : 'أوردر'} #أمر-${trip.id} (${custDisplay})`;

    const insRes = await db.runAsync(
      `INSERT INTO manager_action_requests
       (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, new_values)
       VALUES (?, ?, ?, 'invoice_completion', 'rep_work_order_completion', ?, ?, ?, 'pending', ?)`,
      [
        req.user.id,
        rep?.name || req.user.username || 'مندوب',
        req.user.role || 'rep',
        String(trip.id),
        reqTitle,
        prepared.technicianNotes || prepared.notes || `إتمام عملية بقيمة ${prepared.netTotal} ج.م لأمر شغل #${trip.id}`,
        requestPayloadJson
      ]
    );

    const requestId = insRes.lastID;
    const io = req.app.get('io');
    if (io) {
      const socketPayload = {
        id: requestId,
        user_id: req.user.id,
        user_name: rep?.name || req.user.username || 'مندوب',
        user_role: req.user.role || 'rep',
        action_type: 'invoice_completion',
        resource_name: 'rep_work_order_completion',
        resource_id: String(trip.id),
        resource_title: reqTitle,
        reason: prepared.technicianNotes || prepared.notes || '',
        status: 'pending',
        new_values: requestPayloadJson,
        created_at: new Date().toISOString()
      };
      io.to('role:admin').emit('manager-action-request', socketPayload);
      io.to('role:admin').emit('action-request-new', socketPayload);
    }

    res.status(201).json({
      success: true,
      pending_approval: true,
      request_id: requestId,
      message: 'تم إرسال تفاصيل العملية والجهاز وأسعار الصيانة للمدير العام للمراجعة والتأكيد.',
      summary: summaryPayload
    });
  } catch (err) {
    console.error('Error requesting completion approval:', err);
    res.status(err.status || 500).json({ success: false, message: safeErrorMessage(err, 'فشل في إرسال طلب تأكيد العملية للمدير') });
  }
});

// POST /api/invoices/:id/signature - Save Customer Receipt Signature onto Invoice
router.post('/:id/signature', verifyToken, async (req, res) => {
  try {
    const invoiceId = Number(req.params.id);
    const { signature_data_url } = req.body || {};

    if (!isValidRasterImageDataUrl(signature_data_url, { allowEmpty: false })) {
      return res.status(400).json({
        success: false,
        message: 'يرجى توقيع العميل داخل خانة التوقيع بصيغة صورة صالحة'
      });
    }

    const invoice = await db.getAsync('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'الفاتورة غير موجودة' });
    }

    if (req.user.role !== 'admin' && Number(invoice.rep_id) !== Number(req.user.id)) {
      const isCoRep = invoice.trip_id
        ? await db.getAsync('SELECT 1 FROM trip_reps WHERE trip_id = ? AND rep_id = ?', [invoice.trip_id, req.user.id])
        : null;
      if (!isCoRep) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بتوثيق توقيع هذه الفاتورة' });
      }
    }

    await db.runAsync(
      'UPDATE invoices SET customer_signature = ? WHERE id = ?',
      [signature_data_url.trim(), invoiceId]
    );

    res.json({
      success: true,
      message: 'تم حفظ توقيع العميل على الفاتورة بنجاح',
      customer_signature: signature_data_url.trim()
    });
  } catch (err) {
    console.error('Error saving customer signature:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ توقيع العميل' });
  }
});

// POST /api/invoices/direct (Direct POS Sale from Warehouse / Store, OR Deferred Work-Order Draft Validation)
router.post('/direct', verifyToken, requireAdminOrPermission('sales', 'work-plan', 'customer-offers'), idempotent(), async (req, res) => {
  const { defer_until_work_order } = req.body;

  try {
    const { earlyResponse, prepared } = await validateAndPrepareDirectInvoice({
      reqUser: req.user,
      headers: req.headers,
      body: req.body
    });

    if (earlyResponse) {
      return res.status(earlyResponse.status).json(earlyResponse.body);
    }

    const io = req.app.get('io');

    // Hard guard: Work-order invoices from POS MUST NEVER be saved immediately before the Work Order is saved!
    if (prepared.isWorkOrderMode && defer_until_work_order !== true) {
      return res.status(409).json({
        success: false,
        stale_client: true,
        message: 'تم تحديث نظام أوامر الشغل لمنع حفظ الفاتورة قبل حفظ أمر الشغل. يرجى تحديث الصفحة (F5 / Refresh) والمحاولة مرة أخرى.'
      });
    }

    // Deferred mode for Work Orders: DO NOT save invoice or deduct stock until the Work Order itself is saved!
    if (defer_until_work_order === true && prepared.isWorkOrderMode) {
      const pendingInvoicePayload = {
        ...req.body,
        defer_until_work_order: false,
        issuer_user_id: req.user.id,
        issuer_role: req.user.role,
        confirmed_reserved_stock: Boolean(req.body.confirmed_reserved_stock),
        action_token: req.headers['x-action-token'] || req.body.action_token || null
      };

      const draftSummary = {
        _isUnsavedInvoice: true,
        invoice_id: null,
        invoice_number: prepared.invoiceNumber,
        customer_id: prepared.targetCustomerId,
        customer_name: prepared.customerRecord?.name || '',
        business_name: prepared.customerRecord?.business_name || '',
        customer_location_id: prepared.directLocId || null,
        customer_location_name: prepared.directLocName || '',
        total_amount: prepared.netTotal,
        notes: prepared.notes || '',
        stock_source: prepared.requestedStockSource,
        vehicle_id: prepared.resolvedVehId,
        vehicle_name: prepared.resolvedVehName,
        vehicle_shortages: prepared.vehicleShortages || [],
        has_vehicle_shortage: Boolean(prepared.hasVehicleShortage),
        items: prepared.validatedItems.map(vi => ({
          product_id: vi.product_id,
          product_name: vi.product_name,
          item_type: vi.item_type,
          installation_fee: Number(vi.installation_fee || 0),
          installation_rep_commission: Number(vi.installation_rep_commission || 0),
          quantity: vi.quantity,
          unit_price: vi.unit_price,
          serial_numbers: vi.serial_numbers || []
        })),
        pending_invoice_payload: pendingInvoicePayload
      };

      let workOrderRequestId = null;
      if (!prepared.isAdminIssuer) {
        const rep = await db.getAsync('SELECT name FROM users WHERE id = ?', [req.user.id]);
        const custDisplay = prepared.customerRecord?.business_name || prepared.customerRecord?.name || 'عميل';
        const reqTitle = `طلب أمر شغل (فاتورة معلقة ${prepared.invoiceNumber} - ${custDisplay})`;
        draftSummary.issuer_name = rep?.name || req.user.username || 'كاشير';

        const reqIns = await db.runAsync(
          `INSERT INTO manager_action_requests
           (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, new_values)
           VALUES (?, ?, ?, 'work_order', 'work_order_from_invoice', ?, ?, ?, 'pending', ?)`,
          [
            req.user.id,
            rep?.name || req.user.username || 'كاشير',
            req.user.role || 'cashier',
            'deferred',
            reqTitle,
            prepared.notes || `طلب تحويل فاتورة إلى أمر شغل (${custDisplay}) بقيمة ${prepared.netTotal} ج.م (تحفظ عند اعتماد وحفظ أمر الشغل)`,
            JSON.stringify(draftSummary)
          ]
        );
        workOrderRequestId = reqIns.lastID;
        draftSummary.action_request_id = workOrderRequestId;

        if (io) {
          const reqPayload = {
            id: workOrderRequestId,
            user_id: req.user.id,
            user_name: rep?.name || req.user.username || 'كاشير',
            user_role: req.user.role || 'cashier',
            action_type: 'work_order',
            resource_name: 'work_order_from_invoice',
            resource_id: 'deferred',
            resource_title: reqTitle,
            reason: prepared.notes || `طلب تحويل فاتورة لأمر شغل (${custDisplay})`,
            status: 'pending',
            new_values: JSON.stringify(draftSummary),
            created_at: new Date().toISOString()
          };
          io.to('role:admin').emit('manager-action-request', reqPayload);
          io.to('role:admin').emit('action-request-new', reqPayload);
        }
      }

      return res.status(200).json({
        success: true,
        deferred: true,
        message: !prepared.isAdminIssuer
          ? 'تم إرسال طلب تحويل الفاتورة إلى أمر شغل للمدير العام للموافقة (لن تُحفظ الفاتورة أو يُخصم المخزون إلا عند حفظ أمر الشغل)'
          : 'الفاتورة جاهزة — سيتم حفظها وخصم المخزون تلقائياً عند حفظ أمر الشغل',
        draft: draftSummary,
        pending_invoice_payload: pendingInvoicePayload,
        work_order_action_request_id: workOrderRequestId
      });
    }

    // Immediate commit flow (Regular invoice or legacy non-deferred call)
    const { invoiceId, completeInvoice, rep } = await db.runInTransaction(async (tx) => {
      return commitDirectInvoiceInTx({ tx, prepared });
    });

    await finalizeDirectInvoicePostCommit({ invoiceId, prepared, completeInvoice, io });

    let workOrderRequestId = null;
    if (prepared.isWorkOrderMode && !prepared.isAdminIssuer) {
      const custDisplay = prepared.customerRecord?.business_name || prepared.customerRecord?.name || 'عميل';
      const reqTitle = `طلب تنفيذ أمر شغل لفاتورة #${prepared.invoiceNumber} (${custDisplay})`;
      const draftPayload = {
        invoice_id: invoiceId,
        invoice_number: prepared.invoiceNumber,
        customer_id: prepared.targetCustomerId,
        customer_name: prepared.customerRecord?.name || '',
        business_name: prepared.customerRecord?.business_name || '',
        customer_location_id: prepared.directLocId || null,
        customer_location_name: prepared.directLocName || '',
        total_amount: prepared.netTotal,
        notes: prepared.notes || '',
        stock_source: prepared.requestedStockSource,
        vehicle_id: prepared.resolvedVehId,
        vehicle_name: prepared.resolvedVehName,
        vehicle_shortages: prepared.vehicleShortages || [],
        has_vehicle_shortage: Boolean(prepared.hasVehicleShortage),
        items: prepared.validatedItems.map(vi => ({
          product_id: vi.product_id,
          product_name: vi.product_name,
          item_type: vi.item_type,
          installation_fee: Number(vi.installation_fee || 0),
          installation_rep_commission: Number(vi.installation_rep_commission || 0),
          quantity: vi.quantity,
          unit_price: vi.unit_price,
          serial_numbers: vi.serial_numbers || []
        }))
      };
      const reqIns = await db.runAsync(
        `INSERT INTO manager_action_requests
         (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, new_values)
         VALUES (?, ?, ?, 'work_order', 'work_order_from_invoice', ?, ?, ?, 'pending', ?)`,
        [
          req.user.id,
          rep?.name || req.user.username || 'كاشير',
          req.user.role || 'cashier',
          String(invoiceId),
          reqTitle,
          prepared.notes || `تحويل فاتورة #${prepared.invoiceNumber} لأمر شغل (${custDisplay}) بقيمة ${prepared.netTotal} ج.م`,
          JSON.stringify(draftPayload)
        ]
      );
      workOrderRequestId = reqIns.lastID;

      if (io) {
        const reqPayload = {
          id: workOrderRequestId,
          user_id: req.user.id,
          user_name: rep?.name || req.user.username || 'كاشير',
          user_role: req.user.role || 'cashier',
          action_type: 'work_order',
          resource_name: 'work_order_from_invoice',
          resource_id: String(invoiceId),
          resource_title: reqTitle,
          reason: prepared.notes || `تحويل فاتورة #${prepared.invoiceNumber} لأمر شغل`,
          status: 'pending',
          new_values: JSON.stringify(draftPayload),
          created_at: new Date().toISOString()
        };
        io.to('role:admin').emit('manager-action-request', reqPayload);
        io.to('role:admin').emit('action-request-new', reqPayload);
      }
    }

    res.status(201).json({
      success: true,
      message: prepared.isWorkOrderMode && !prepared.isAdminIssuer
        ? 'تم إصدار الفاتورة وإرسال طلب تنفيذ أمر الشغل للمدير العام للموافقة بنجاح'
        : prepared.isWorkOrderMode && prepared.isAdminIssuer
        ? 'تم إصدار الفاتورة وجاهز الآن لتحويلها وفتح صفحة أمر الشغل'
        : 'تم إصدار الفاتورة المباشرة وخصم المخزون بنجاح',
      invoice: completeInvoice,
      work_order_action_request_id: workOrderRequestId
    });

  } catch (err) {
    console.error('Direct invoice error:', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : ('خطأ في إنشاء الفاتورة المباشرة: ' + err.message) });
  }
});

// GET /api/invoices (List invoices with filter)
router.get('/', verifyToken, async (req, res) => {
  const { trip_id, rep_id, customer_id, limit } = req.query;

  try {
    let sql = `
      SELECT inv.*, c.name as customer_name, c.business_name, c.address as customer_address,
             u.name as rep_name, u.phone as rep_phone
      FROM invoices inv
      JOIN customers c ON c.id = inv.customer_id
      JOIN users u ON u.id = inv.rep_id
      WHERE 1=1
    `;
    const params = [];

    // If rep, restrict to own invoices unless admin
    if (req.user.role === 'rep') {
      sql += ' AND inv.rep_id = ?';
      params.push(req.user.id);
    } else if (rep_id) {
      sql += ' AND inv.rep_id = ?';
      params.push(rep_id);
    }

    if (trip_id) {
      sql += ' AND inv.trip_id = ?';
      params.push(trip_id);
    }

    if (customer_id) {
      sql += ' AND inv.customer_id = ?';
      params.push(customer_id);
    }

    sql += ' ORDER BY inv.created_at DESC LIMIT ?';
    params.push(Number(limit) || 100);

    const invoices = await db.allAsync(sql, params);

    for (const inv of invoices) {
      inv.items = await db.allAsync(`
        SELECT ii.*, p.name as product_name, p.code as product_code, p.unit
        FROM invoice_items ii
        JOIN products p ON p.id = ii.product_id
        WHERE ii.invoice_id = ?
      `, [inv.id]);
    }

    res.json({ success: true, invoices });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب الفواتير' });
  }
});

// GET /api/invoices/all-transactions (Unified Ledger: Sales, Purchases, Returns, Work Orders)
router.get('/all-transactions', verifyToken, requireAdminOrPermission('all-invoices', 'reports', 'sales', 'partners-accounts'), async (req, res) => {
  const { type = 'all', search = '', limit = 300 } = req.query;

  try {
    const transactions = [];

    // 1. Sales Invoices
    if (type === 'all' || type === 'sale') {
      const sales = await db.allAsync(`
        SELECT inv.id, 
               'sale' as type,
               inv.invoice_number as doc_number,
               COALESCE(c.name, 'عميل نقدي عام') as party_name,
               COALESCE(c.business_name, '') as party_business,
               COALESCE(u.name, 'المبيعات المباشرة') as rep_name,
               inv.total_amount,
               inv.paid_amount,
               inv.remaining_amount,
               inv.payment_status,
               inv.payment_method,
               inv.payment_breakdown,
               inv.is_direct_sale,
               COALESCE(inv.sale_type, 'retail') as sale_type,
               inv.created_at as date,
               inv.notes,
               (SELECT COUNT(*) FROM invoice_items WHERE invoice_id = inv.id) as items_count
        FROM invoices inv
        LEFT JOIN customers c ON inv.customer_id = c.id
        LEFT JOIN users u ON inv.rep_id = u.id
        ORDER BY inv.created_at DESC
        LIMIT 200
      `);
      transactions.push(...sales);
    }

    // 2. Purchases from Suppliers
    if (type === 'all' || type === 'purchase') {
      const purchases = await db.allAsync(`
        SELECT p.id,
               'purchase' as type,
               p.purchase_number as doc_number,
               COALESCE(s.company_name, s.name) as party_name,
               s.name as party_business,
               'المقر الرئيسي' as rep_name,
               p.total_amount,
               p.paid_amount,
               p.remaining_amount,
               p.payment_status,
               p.payment_method,
               0 as is_direct_sale,
               p.created_at as date,
               p.notes,
               (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = p.id) as items_count
        FROM purchases p
        LEFT JOIN suppliers s ON p.supplier_id = s.id
        ORDER BY p.created_at DESC
        LIMIT 200
      `);
      transactions.push(...purchases);
    }

    // 3. Returns (مرتجعات)
    if (type === 'all' || type === 'return') {
      const returns = await db.allAsync(`
        SELECT r.id,
               'return' as type,
               r.return_number as doc_number,
               COALESCE(c.name, 'عميل نقدي') as party_name,
               COALESCE(c.business_name, '') as party_business,
               'إدارة المرتجعات' as rep_name,
               r.total_refund_amount as total_amount,
               r.total_refund_amount as paid_amount,
               0 as remaining_amount,
               'refunded' as payment_status,
               r.refund_method as payment_method,
               0 as is_direct_sale,
               r.created_at as date,
               r.notes,
               (SELECT COUNT(*) FROM return_items WHERE return_id = r.id) as items_count
        FROM returns r
        LEFT JOIN customers c ON r.customer_id = c.id
        ORDER BY r.created_at DESC
        LIMIT 200
      `);
      transactions.push(...returns);
    }

    // 4. Work Orders (أوامر الشغل والرحلات)
    if (type === 'all' || type === 'work_order') {
      const trips = await db.allAsync(`
        SELECT t.id,
               'work_order' as type,
               'TRIP-' || t.id as doc_number,
               CASE 
                 WHEN t.order_type = 'service' THEN 'أمر صيانة: ' || COALESCE(t.device_model, 'جهاز عميل')
                 WHEN t.order_type = 'both' THEN 'بضاعة وصيانة: ' || COALESCE(t.device_model, '')
                 ELSE 'رحلة توزيع وتسليم بضاعة'
               END as party_name,
               t.maintenance_notes as party_business,
               COALESCE(u.name, 'المندوب') as rep_name,
               COALESCE(t.total_sales_amount, t.service_fee, 0) as total_amount,
               COALESCE(t.cash_collected, 0) as paid_amount,
               0 as remaining_amount,
               t.status as payment_status,
               'تسوية عهدة' as payment_method,
               0 as is_direct_sale,
               t.start_time as date,
               t.notes,
               (SELECT COUNT(*) FROM trip_items WHERE trip_id = t.id) as items_count
        FROM trips t
        LEFT JOIN users u ON t.rep_id = u.id
        WHERE t.id > 0
        ORDER BY t.created_at DESC
        LIMIT 200
      `);
      transactions.push(...trips);
    }

    // Filter by search if provided
    let filtered = transactions;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = transactions.filter(t => 
        (t.doc_number && t.doc_number.toLowerCase().includes(q)) ||
        (t.party_name && t.party_name.toLowerCase().includes(q)) ||
        (t.rep_name && t.rep_name.toLowerCase().includes(q)) ||
        (t.notes && t.notes.toLowerCase().includes(q))
      );
    }

    // Sort by date DESC
    filtered.sort((a, b) => new Date(b.date) - new Date(a.date));

    // Summary calculations
    let totalSales = 0;
    let totalPurchases = 0;
    let totalReturns = 0;
    let totalWorkOrders = 0;

    for (const t of filtered) {
      const amt = Number(t.total_amount) || 0;
      if (t.type === 'sale') totalSales += amt;
      else if (t.type === 'purchase') totalPurchases += amt;
      else if (t.type === 'return') totalReturns += amt;
      else if (t.type === 'work_order') totalWorkOrders += amt;
    }

    res.json({
      success: true,
      transactions: filtered.slice(0, Number(limit) || 300),
      summary: {
        totalSales,
        totalPurchases,
        totalReturns,
        totalWorkOrders,
        netFlow: totalSales - totalPurchases - totalReturns
      }
    });

  } catch (err) {
    console.error('All transactions error:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل الحركات والفواتير' });
  }
});


// GET /api/invoices/:id - Get full sales invoice details with items & serials
router.get('/:id', verifyToken, async (req, res) => {
  const invoiceId = req.params.id;
  try {
    const invoice = await db.getAsync(`
      SELECT inv.*, 
             c.name as customer_name, c.business_name, c.phone as customer_phone, c.address as customer_address,
             u.name as rep_name, u.phone as rep_phone
      FROM invoices inv
      LEFT JOIN customers c ON inv.customer_id = c.id
      LEFT JOIN users u ON inv.rep_id = u.id
      WHERE inv.id = ?
    `, [invoiceId]);

    if (!invoice) {
      return res.status(404).json({ success: false, message: 'الفاتورة غير موجودة' });
    }

    const canViewAllInvoices = req.user.role === 'admin' ||
      (Array.isArray(req.user.permissions) && ['all-invoices', 'reports', 'sales', 'returns'].some(p => req.user.permissions.includes(p)));
    if (!canViewAllInvoices && Number(invoice.rep_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بالاطلاع على فاتورة مندوب آخر' });
    }

    const items = await db.allAsync(`
      SELECT ii.*, p.name as product_name, p.code as product_code, p.unit, p.has_serial
      FROM invoice_items ii
      JOIN products p ON ii.product_id = p.id
      WHERE ii.invoice_id = ?
    `, [invoiceId]);

    for (const it of items) {
      try {
        it.serial_numbers = it.serial_numbers ? (typeof it.serial_numbers === 'string' ? JSON.parse(it.serial_numbers) : it.serial_numbers) : [];
      } catch (e) {
        it.serial_numbers = it.serial_numbers ? it.serial_numbers.split(',').map(s => s.trim()) : [];
      }
    }

    let parsedBreakdown = [];
    if (invoice.payment_breakdown) {
      try {
        parsedBreakdown = typeof invoice.payment_breakdown === 'string'
          ? JSON.parse(invoice.payment_breakdown)
          : invoice.payment_breakdown;
      } catch (_) {
        parsedBreakdown = [];
      }
    }
    if ((!Array.isArray(parsedBreakdown) || parsedBreakdown.length === 0) && invoice.payment_method === 'split') {
      const pRows = await db.allAsync('SELECT payment_method as method, amount FROM invoice_payments WHERE invoice_id = ?', [invoiceId]);
      parsedBreakdown = pRows || [];
    }

    res.json({ success: true, invoice: { ...invoice, payment_breakdown: parsedBreakdown, items } });
  } catch (err) {
    console.error('Error fetching invoice details:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات الفاتورة' });
  }
});

// PUT /api/invoices/:id - Edit sales invoice (payment status, amounts, discount, customer, notes)
router.put('/:id', verifyToken, requireAdminOrPermission('all-invoices', 'sales'), requireInvoiceEditAction, async (req, res) => {
  const invoiceId = req.params.id;
  const {
    customer_id,
    payment_method,
    payment_status,
    paid_amount,
    discount_amount,
    discount_notes,
    due_date,
    notes
  } = req.body;

  try {
    const existing = await db.getAsync('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'الفاتورة غير موجودة' });
    }

    const oldCustomerId = existing.customer_id;
    const oldRemaining = Number(existing.remaining_amount) || 0;
    const grossSubtotal = Number(existing.subtotal) || Number(existing.total_amount);

    const targetCustomerId = customer_id !== undefined ? (customer_id ? Number(customer_id) : null) : oldCustomerId;
    const newDiscount = discount_amount !== undefined ? Math.max(0, Number(discount_amount) || 0) : Number(existing.discount_amount);
    const newTotal = Math.max(0, grossSubtotal - newDiscount);

    let newStatus = payment_status !== undefined ? payment_status : existing.payment_status;
    let newPaid = 0;
    let newRemaining = 0;

    if (newStatus === 'credit') {
      newPaid = 0;
      newRemaining = newTotal;
    } else if (newStatus === 'partial') {
      newPaid = paid_amount !== undefined ? Math.min(newTotal, Math.max(0, Number(paid_amount) || 0)) : Number(existing.paid_amount);
      newRemaining = Math.max(0, newTotal - newPaid);
    } else {
      newStatus = 'paid';
      newPaid = newTotal;
      newRemaining = 0;
    }

    await db.runInTransaction(async (tx) => {
      // 1. Revert old remaining debt on old customer
      if (oldRemaining > 0 && oldCustomerId) {
        await tx.runAsync('UPDATE customers SET balance = balance - ? WHERE id = ?', [oldRemaining, oldCustomerId]);
      }
      // 2. Apply new remaining debt on new customer
      if (newRemaining > 0 && targetCustomerId) {
        await tx.runAsync('UPDATE customers SET balance = balance + ? WHERE id = ?', [newRemaining, targetCustomerId]);
      }

      // Update invoice record
      const resolvedPaymentMethod = payment_method !== undefined ? payment_method : existing.payment_method;
      const clearSplit = resolvedPaymentMethod !== 'split' || newStatus !== 'paid';
      await tx.runAsync(`
        UPDATE invoices
        SET customer_id = ?,
            total_amount = ?,
            discount_amount = ?,
            discount_notes = ?,
            payment_method = ?,
            payment_breakdown = ?,
            payment_status = ?,
            paid_amount = ?,
            remaining_amount = ?,
            due_date = ?,
            notes = ?
        WHERE id = ?
      `, [
        targetCustomerId,
        newTotal,
        newDiscount,
        discount_notes !== undefined ? discount_notes : existing.discount_notes,
        resolvedPaymentMethod,
        clearSplit ? null : existing.payment_breakdown,
        newStatus,
        newPaid,
        newRemaining,
        due_date !== undefined ? due_date : existing.due_date,
        notes !== undefined ? notes : existing.notes,
        invoiceId
      ]);
      if (clearSplit) {
        await tx.runAsync('DELETE FROM invoice_payments WHERE invoice_id = ?', [invoiceId]);
      }
    });

    const updated = await db.getAsync(`
      SELECT inv.*, c.name as customer_name, c.business_name
      FROM invoices inv
      LEFT JOIN customers c ON inv.customer_id = c.id
      WHERE inv.id = ?
    `, [invoiceId]);

    // Editing paid_amount / payment method must move the drawer with it.
    try {
      await reconcileInvoiceDrawerFlow(Number(invoiceId));
    } catch (e) {
      console.error('Drawer reconcile after invoice edit failed:', e);
    }

    res.json({
      success: true,
      message: 'تم تحديث بيانات الفاتورة والحسابات بنجاح',
      invoice: updated
    });
  } catch (err) {
    console.error('Error updating invoice:', err);
    res.status(500).json({ success: false, message: 'خطأ في تحديث الفاتورة: ' + err.message });
  }
});

module.exports = router;

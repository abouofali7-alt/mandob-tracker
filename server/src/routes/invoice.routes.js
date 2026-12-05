const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdminOrPermission, requireScopedActionToken } = require('../middleware/auth');
const requireInvoiceEditAction = requireScopedActionToken({ actionTypes: ['edit'], resourceNames: ['فاتورة / حركة مالية', 'invoice'] });
const { checkAndTriggerCustomerMilestone } = require('../utils/milestoneHelper');
const { getVehicleProductQty, adjustVehicleProductStock } = require('../utils/vehicleStock');
const {
  calculateAndRecordEmployeeCommission,
  validateAndPrepareDirectInvoice,
  commitDirectInvoiceInTx,
  finalizeDirectInvoicePostCommit
} = require('../utils/directInvoiceHelper');

// POST /api/invoices (Rep creates an invoice)
router.post('/', verifyToken, async (req, res) => {
  const { customer_id, items, payment_status, notes, lat, lng, sale_type = 'retail', customer_location_id, customer_location_name, customer_location_address, trip_id } = req.body;
  // items: [{ product_id, quantity }]

  if (!customer_id) {
    return res.status(400).json({ success: false, message: 'يرجى اختيار العميل المسند إليك' });
  }

  try {
    // 1. Get targeted or active in-progress trip for this rep (supports multi-rep & paused orders)
    const trip = trip_id
      ? await db.getAsync(
          `SELECT t.* FROM trips t
           LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
           WHERE t.id = ? AND (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress'
           LIMIT 1`,
          [req.user.id, Number(trip_id), req.user.id, req.user.id]
        )
      : await db.getAsync(
          `SELECT t.* FROM trips t
           LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
           WHERE (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress'
           ORDER BY t.id DESC LIMIT 1`,
          [req.user.id, req.user.id, req.user.id]
        );

    if (!trip) {
      return res.status(400).json({ 
        success: false, 
        message: 'لا يمكنك إصدار فاتورة بدون وجود رحلة وعهدة نشطة جارية' 
      });
    }

    const hasService = trip.order_type === 'service' || trip.order_type === 'both';
    const serviceFee = hasService ? (Number(trip.service_fee) || 0) : 0;

    if (!customer_id) {
      return res.status(400).json({ success: false, message: 'يرجى اختيار العميل المسند إليك' });
    }

    if ((!items || !items.length) && !hasService) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد كميات المنتجات المباعة' });
    }

    // 2. Validate custody & fetch official fixed prices (PRICES ARE READ-ONLY & BACKEND CONTROLLED!)
    let itemsTotal = 0;
    let itemsDiscountSum = 0;
    const validatedItems = [];

    if (items && Array.isArray(items)) {
      for (const item of items) {
        const pId = Number(item.product_id);
        const qty = Number(item.quantity);

        if (!Number.isInteger(qty) || qty <= 0) {
          return res.status(400).json({ success: false, message: 'الكمية المباعة يجب أن تكون عدداً صحيحاً أكبر من الصفر' });
        }

        // Check official product price from database (PREVENTS ANY PRICE TAMPERING!)
        const product = await db.getAsync('SELECT id, name, unit_price, wholesale_price, has_serial FROM products WHERE id = ?', [pId]);
        if (!product) {
          return res.status(400).json({ success: false, message: `المنتج رقم ${pId} غير صالح` });
        }

        // Check custody remaining for this rep in this trip (manual trip_items OR assigned vehicle contents)
        const custodyItem = await db.getAsync(
          'SELECT quantity_given, quantity_sold, from_invoice FROM trip_items WHERE trip_id = ? AND product_id = ?',
          [trip.id, pId]
        );

        let fromVehicleCustody = false;
        if (custodyItem && !custodyItem.from_invoice) {
          const remainingInCustody = custodyItem.quantity_given - custodyItem.quantity_sold;
          if (qty > remainingInCustody) {
            return res.status(400).json({
              success: false,
              message: `الكمية المطلوبة من (${product.name}) هي ${qty}، بينما المتبقي معك في العهدة هو ${remainingInCustody} فقط`
            });
          }
        } else if (trip.vehicle_id) {
          const vehQty = await getVehicleProductQty(trip.vehicle_id, pId);
          if (vehQty <= 0) {
            return res.status(400).json({ success: false, message: `المنتج (${product.name}) غير متوفر في عهدة العربية المسندة (${trip.vehicle_name || ''})` });
          }
          if (qty > vehQty) {
            return res.status(400).json({
              success: false,
              message: `الكمية المطلوبة من (${product.name}) هي ${qty}، بينما المتبقي في عهدة العربية هو ${vehQty} فقط`
            });
          }
          fromVehicleCustody = true;
        } else {
          return res.status(400).json({ success: false, message: `المنتج (${product.name}) غير موجود في عهدتك المسلمة` });
        }

        // If product has serial tracking, validate rep's custody serials (trip or vehicle)
        let cleanSerials = null;
        if (product.has_serial === 1) {
          if (!item.serial_numbers || !Array.isArray(item.serial_numbers) || item.serial_numbers.length !== qty) {
            return res.status(400).json({
              success: false,
              message: `يجب تحديد ${qty} أرقام تسلسلية (سيريالات) لتسليم الصنف (${product.name})`
            });
          }

          cleanSerials = item.serial_numbers.map(s => String(s).trim());
          const sSet = new Set();
          for (const sn of cleanSerials) {
            if (sSet.has(sn)) {
              return res.status(400).json({
                success: false,
                message: `السيريال (${sn}) مكرر في فاتورة الصنف (${product.name})`
              });
            }
            sSet.add(sn);

            const serialRecord = fromVehicleCustody
              ? await db.getAsync(
                  "SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)",
                  [pId, sn, trip.vehicle_id]
                )
              : await db.getAsync(
                  "SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ? AND used_trip_id = ? AND status = 'with_rep'",
                  [pId, sn, trip.id]
                );

            if (!serialRecord) {
              return res.status(400).json({
                success: false,
                message: `السيريال (${sn}) غير موجود في ${fromVehicleCustody ? 'عهدة العربية' : 'عهدتك الحالية'} للصنف (${product.name}) أو تم تسليمه مسبقاً`
              });
            }
          }
        }

        const effectivePrice = sale_type === 'wholesale'
          ? (product.wholesale_price && product.wholesale_price > 0 ? Number(product.wholesale_price) : Number(product.unit_price))
          : Number(product.unit_price);

        const rawPrice = qty * effectivePrice;
        const dType = item.discount_type === 'percent' ? 'percent' : 'fixed';
        let dAmount = 0;
        let dPercent = 0;
        if (dType === 'percent') {
          dPercent = Math.max(0, Math.min(100, Number(item.discount_percent || item.discount || 0) || 0));
          dAmount = Math.round(((rawPrice * dPercent) / 100) * 100) / 100;
        } else {
          dAmount = Math.max(0, Number(item.discount_amount !== undefined ? item.discount_amount : (item.discount || 0)) || 0);
          dPercent = rawPrice > 0 ? Math.round(((dAmount / rawPrice) * 100) * 100) / 100 : 0;
        }
        dAmount = Math.min(rawPrice, Math.max(0, dAmount));
        itemsDiscountSum += dAmount;
        const itemTotal = Math.max(0, rawPrice - dAmount);
        itemsTotal += itemTotal;

        validatedItems.push({
          product_id: pId,
          product_name: product.name,
          quantity: qty,
          unit_price: effectivePrice,
          total_price: itemTotal,
          serial_numbers: cleanSerials,
          discount_type: dType,
          discount_percent: dPercent,
          discount_amount: dAmount,
          from_vehicle: fromVehicleCustody
        });
      }
    }

    if (validatedItems.length === 0 && !hasService) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد كميات صالحة للمنتجات أو إتمام الصيانة' });
    }

    // Gross subtotal = items total + maintenance service fee
    const safeServiceFee = Math.max(0, Number(serviceFee) || 0);
    const grossSubtotal = itemsTotal + safeServiceFee;

    // 3. Handle Discount & Admin Approval Verification (covers top-level AND per-item discounts)
    const requestedDiscount = Math.max(0, Number(req.body.discount_amount) || 0);
    const totalRequestedDiscount = requestedDiscount + itemsDiscountSum;
    const discountRequestId = req.body.discount_request_id ? Number(req.body.discount_request_id) : null;
    let appliedDiscount = 0;
    let discountNotes = '';
    let consumeDiscountReqId = null;

    if (totalRequestedDiscount > 0) {
      if (req.user.role === 'rep') {
        if (!discountRequestId) {
          return res.status(400).json({ 
            success: false, 
            message: 'لا يمكن تطبيق خصم بدون إذن وموافقة مسبقة من الإدارة' 
          });
        }

        const discReq = await db.getAsync(
          `SELECT * FROM discount_requests 
           WHERE id = ? AND rep_id = ? AND customer_id = ? AND status IN ('approved', 'modified')`,
          [discountRequestId, req.user.id, customer_id]
        );

        if (!discReq) {
          return res.status(400).json({ 
            success: false, 
            message: 'طلب الخصم غير موجود أو لم يتم اعتماده من الإدارة' 
          });
        }

        const approvedCap = Number(discReq.approved_discount !== null ? discReq.approved_discount : discReq.requested_discount) || 0;
        if (totalRequestedDiscount > approvedCap + 0.01) {
          return res.status(400).json({ 
            success: false, 
            message: `قيمة الخصم المطلوبة (${totalRequestedDiscount} ج.م) تتجاوز الحد المعتمد من الإدارة وهو (${approvedCap} ج.م)` 
          });
        }

        appliedDiscount = Math.min(requestedDiscount, grossSubtotal);
        discountNotes = discReq.admin_notes || '';
        consumeDiscountReqId = discountRequestId;
      } else {
        appliedDiscount = Math.min(requestedDiscount, grossSubtotal);
      }
    }

    const netTotal = Math.max(0, grossSubtotal - appliedDiscount);

    // 4. Payment calculations & method (strict bounds)
    const paymentMethod = req.body.payment_method || 'cash';
    const normalizedPaymentStatus = ['paid', 'partial', 'credit'].includes(payment_status || 'paid')
      ? (payment_status || 'paid')
      : 'paid';
    let paidAmt = netTotal;
    let remainingAmt = 0;

    if (normalizedPaymentStatus === 'credit') {
      paidAmt = 0;
      remainingAmt = netTotal;
    } else if (normalizedPaymentStatus === 'partial') {
      paidAmt = Math.max(0, Math.min(netTotal, Number(req.body.paid_amount) || 0));
      remainingAmt = Math.max(0, netTotal - paidAmt);
    }

    // 5. Generate unique invoice number: INV-TIMESTAMP-RANDOM
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const invoiceNumber = `INV-${dateStr}-${rand}`;

    // Resolve customer location
    let resolvedLocId = customer_location_id ? Number(customer_location_id) : null;
    let resolvedLocName = customer_location_name || null;
    let resolvedLocAddress = customer_location_address || null;

    if (resolvedLocId) {
      const loc = await db.getAsync('SELECT * FROM customer_locations WHERE id = ?', [resolvedLocId]);
      if (loc) {
        resolvedLocName = resolvedLocName || loc.name;
        resolvedLocAddress = resolvedLocAddress || loc.address;
      }
    } else if (customer_id) {
      const defLoc = await db.getAsync('SELECT * FROM customer_locations WHERE customer_id = ? AND is_default = 1', [customer_id]);
      if (defLoc) {
        resolvedLocId = defLoc.id;
        resolvedLocName = defLoc.name;
        resolvedLocAddress = defLoc.address;
      }
    }

    // 6-9. Execute atomically in a database transaction
    const invoiceId = await db.runInTransaction(async (tx) => {
      if (consumeDiscountReqId) {
        const dRes = await tx.runAsync(
          "UPDATE discount_requests SET status = 'used' WHERE id = ? AND status IN ('approved', 'modified')",
          [consumeDiscountReqId]
        );
        if ((dRes?.changes || 0) !== 1) {
          throw new Error('تم استخدام طلب الخصم المعتمد مسبقاً');
        }
      }

      const anyFromVehicle = validatedItems.some(v => v.from_vehicle);
      const invoiceResult = await tx.runAsync(
        `INSERT INTO invoices 
         (invoice_number, trip_id, rep_id, customer_id, total_amount, subtotal, discount_amount, discount_request_id, discount_notes, payment_status, paid_amount, remaining_amount, payment_method, due_date, lat_at_sale, lng_at_sale, notes, service_fee, device_model, serial_number, maintenance_notes, sale_type, customer_location_id, customer_location_name, customer_location_address, stock_source, vehicle_id, vehicle_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceNumber,
          trip.id,
          req.user.id,
          customer_id,
          netTotal,
          grossSubtotal,
          appliedDiscount,
          discountRequestId,
          discountNotes,
          normalizedPaymentStatus,
          paidAmt,
          remainingAmt,
          paymentMethod,
          req.body.due_date || null,
          lat ? Number(lat) : null,
          lng ? Number(lng) : null,
          notes || '',
          safeServiceFee,
          trip.device_model || '',
          trip.serial_number || '',
          trip.technician_notes || trip.maintenance_notes || '',
          sale_type || 'retail',
          resolvedLocId,
          resolvedLocName,
          resolvedLocAddress,
          anyFromVehicle ? 'vehicle' : 'main',
          anyFromVehicle ? trip.vehicle_id : null,
          anyFromVehicle ? (trip.vehicle_name || '') : ''
        ]
      );

      const newInvoiceId = invoiceResult.lastID;

      if (remainingAmt > 0) {
        await tx.runAsync(
          'UPDATE customers SET balance = balance + ? WHERE id = ?',
          [remainingAmt, customer_id]
        );
      }

      if (hasService) {
        await tx.runAsync(
          "UPDATE trips SET maintenance_status = 'delivered' WHERE id = ?",
          [trip.id]
        );
      }

      for (const vItem of validatedItems) {
        const serialsJson = (vItem.serial_numbers && vItem.serial_numbers.length > 0)
          ? JSON.stringify(vItem.serial_numbers)
          : null;

        await tx.runAsync(
          `INSERT INTO invoice_items (invoice_id, product_id, quantity, unit_price, total_price, serial_numbers, discount_type, discount_percent, discount_amount)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [newInvoiceId, vItem.product_id, vItem.quantity, vItem.unit_price, vItem.total_price, serialsJson, vItem.discount_type || 'fixed', vItem.discount_percent || 0, vItem.discount_amount || 0]
        );

        if (vItem.serial_numbers && vItem.serial_numbers.length > 0) {
          for (const sNum of vItem.serial_numbers) {
            const sUpd = vItem.from_vehicle
              ? await tx.runAsync(
                  `UPDATE product_serials
                   SET status = 'sold', sold_invoice_id = ?, used_trip_id = ?, notes = COALESCE(notes || ' ', '') || ?
                   WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)`,
                  [newInvoiceId, trip.id, `تم البيع بفاتورة ${invoiceNumber}`, sNum.trim(), vItem.product_id, trip.vehicle_id]
                )
              : await tx.runAsync(
                  `UPDATE product_serials 
                   SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
                   WHERE serial_number = ? AND product_id = ? AND status = 'with_rep' AND used_trip_id = ?`,
                  [newInvoiceId, `تم البيع بفاتورة ${invoiceNumber}`, sNum.trim(), vItem.product_id, trip.id]
                );
            if ((sUpd?.changes || 0) !== 1) {
              throw new Error(`عفواً، السيريال (${sNum}) لم يعد متاحاً بعهدة هذه الرحلة`);
            }
          }
        }

        if (vItem.from_vehicle) {
          await adjustVehicleProductStock(trip.vehicle_id, vItem.product_id, -vItem.quantity, tx);
        } else {
          const custodyUpd = await tx.runAsync(
            `UPDATE trip_items 
             SET quantity_sold = quantity_sold + ? 
             WHERE trip_id = ? AND product_id = ? AND (quantity_given - quantity_sold) >= ?`,
            [vItem.quantity, trip.id, vItem.product_id, vItem.quantity]
          );
          if ((custodyUpd?.changes || 0) !== 1) {
            throw new Error(`عفواً، الكمية المتبقية في العهدة للصنف "${vItem.product_name}" غير كافية لإتمام الفاتورة`);
          }
        }
      }

      await tx.runAsync(
        `UPDATE trips SET total_sales_amount = total_sales_amount + ? WHERE id = ?`,
        [netTotal, trip.id]
      );

      await tx.runAsync(
        `UPDATE trip_customers 
         SET status = 'delivered', invoice_id = ?
         WHERE trip_id = ? AND customer_id = ?`,
        [newInvoiceId, trip.id, customer_id]
      );

      return newInvoiceId;
    });

    // 10. Fetch full invoice details for response & real-time socket emit to admin
    const customer = await db.getAsync('SELECT name, business_name, phone, address FROM customers WHERE id = ?', [customer_id]);
    const rep = await db.getAsync('SELECT name, phone FROM users WHERE id = ?', [req.user.id]);

    const completeInvoice = {
      id: invoiceId,
      invoice_number: invoiceNumber,
      trip_id: trip.id,
      rep_id: req.user.id,
      rep_name: rep.name,
      customer_id,
      customer_name: customer.name,
      business_name: customer.business_name,
      customer_address: customer.address,
      subtotal: grossSubtotal,
      discount_amount: appliedDiscount,
      total_amount: netTotal,
      paid_amount: paidAmt,
      remaining_amount: remainingAmt,
      payment_method: paymentMethod,
      payment_status: payment_status || 'paid',
      service_fee: serviceFee,
      device_model: trip.device_model || '',
      serial_number: trip.serial_number || '',
      maintenance_notes: trip.technician_notes || trip.maintenance_notes || '',
      lat_at_sale: lat,
      lng_at_sale: lng,
      created_at: new Date().toISOString(),
      items: validatedItems
    };

    // Calculate employee commission if rep account is linked to an employee
    await calculateAndRecordEmployeeCommission({
      userId: req.user.id,
      invoiceId,
      invoiceNumber,
      customerName: customer?.name || customer?.business_name,
      items: validatedItems,
      totalAmount: netTotal,
      serviceFee: serviceFee,
      isServiceOrder: hasService
    });

    // Emit live notification to Admin dashboard via WebSocket
    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:all-invoices').to('perm:sales').to(`user:${req.user.id}`).emit('new-invoice', completeInvoice);
    }

    // Check if customer hit their target invoices milestone
    await checkAndTriggerCustomerMilestone(customer_id, io);

    res.status(201).json({
      success: true,
      message: 'تم إتمام الفاتورة وتحديث العهدة وإرسال البيانات للإدارة بنجاح',
      invoice: completeInvoice
    });

  } catch (err) {
    console.error('Invoice creation error:', err);
    res.status(500).json({ success: false, message: 'خطأ في إنشاء الفاتورة' });
  }
});

// POST /api/invoices/direct (Direct POS Sale from Warehouse / Store, OR Deferred Work-Order Draft Validation)
router.post('/direct', verifyToken, requireAdminOrPermission('sales', 'work-plan', 'customer-offers'), async (req, res) => {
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

    res.json({ success: true, invoice: { ...invoice, items } });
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
      await tx.runAsync(`
        UPDATE invoices
        SET customer_id = ?,
            total_amount = ?,
            discount_amount = ?,
            discount_notes = ?,
            payment_method = ?,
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
        payment_method !== undefined ? payment_method : existing.payment_method,
        newStatus,
        newPaid,
        newRemaining,
        due_date !== undefined ? due_date : existing.due_date,
        notes !== undefined ? notes : existing.notes,
        invoiceId
      ]);
    });

    const updated = await db.getAsync(`
      SELECT inv.*, c.name as customer_name, c.business_name
      FROM invoices inv
      LEFT JOIN customers c ON inv.customer_id = c.id
      WHERE inv.id = ?
    `, [invoiceId]);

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

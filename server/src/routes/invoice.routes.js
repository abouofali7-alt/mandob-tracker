const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdminOrPermission, requireScopedActionToken } = require('../middleware/auth');
const requireInvoiceEditAction = requireScopedActionToken({ actionTypes: ['edit'], resourceNames: ['فاتورة / حركة مالية', 'invoice'] });
const { checkAndTriggerCustomerMilestone } = require('../utils/milestoneHelper');
const { computeProductLineCommission } = require('../utils/productCommission');
const { resolveSideVehicleId, getVehicleProductQty, adjustVehicleProductStock } = require('../utils/vehicleStock');

// Helper to calculate and record employee commissions based on employee settings
async function calculateAndRecordEmployeeCommission({
  userId,
  invoiceId,
  invoiceNumber,
  customerName,
  items,
  totalAmount,
  serviceFee = 0,
  isServiceOrder = false
}) {
  try {
    if (!userId) return;
    const user = await db.getAsync('SELECT id, employee_id, name, username FROM users WHERE id = ?', [userId]);
    if (!user || !user.employee_id) return;

    const employee = await db.getAsync("SELECT * FROM employees WHERE id = ? AND status = 'active'", [user.employee_id]);
    if (!employee) return;

    const salaryType = employee.salary_type; // 'fixed', 'commission', 'fixed_and_commission'
    if (salaryType === 'fixed') return;

    const commTarget = employee.commission_target || 'all_sales'; // 'all_sales', 'department_sales', 'item_commissions', 'work_orders', 'both', 'department_sales_and_work_orders', 'item_commissions_and_work_orders'
    const calcBase = employee.commission_calculation_base || 'sales'; // 'sales' | 'profit'

    // 1. Sales & Item-based Commission
    if (commTarget === 'item_commissions' || commTarget === 'item_commissions_and_work_orders') {
      // Calculate per-item commission from products table
      if (items && items.length > 0) {
        let totalItemComm = 0;
        const detailsList = [];
        for (const it of items) {
          const p = await db.getAsync(
            'SELECT id, name, unit_price, purchase_price, commission_type, commission_value, commission_base FROM products WHERE id = ?',
            [it.product_id]
          );
          if (p && p.commission_value > 0 && p.commission_type !== 'none') {
            const qty = Number(it.quantity) || 1;
            const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0));
            const { amount: lineComm, detailText } = computeProductLineCommission({
              product: p,
              quantity: qty,
              sellPrice
            });
            if (lineComm > 0) {
              detailsList.push(detailText);
              totalItemComm += lineComm;
            }
          }
        }

        if (totalItemComm > 0) {
          await db.runAsync(`
            INSERT INTO employee_commissions (
              employee_id, user_id, transaction_type, reference_id, reference_number,
              customer_name, transaction_amount, commission_rate, commission_amount, notes
            ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
          `, [
            employee.id,
            user.id,
            invoiceId,
            invoiceNumber,
            customerName || '',
            totalAmount || 0,
            0,
            totalItemComm,
            `عمولة أصناف محددة على فاتورة ${invoiceNumber}: [${detailsList.join('، ')}]`
          ]);
        }
      }
    } else if (commTarget === 'all_sales' || commTarget === 'both') {
      const salesPct = Number(employee.sales_commission_percentage) || 0;
      if (salesPct > 0) {
        if (calcBase === 'profit') {
          // Calculate net profit across merchandise items: (selling_price - purchase_cost) * quantity
          let totalMerchandiseProfit = 0;
          if (items && items.length > 0) {
            for (const it of items) {
              const p = await db.getAsync('SELECT unit_price, purchase_price FROM products WHERE id = ?', [it.product_id]);
              const costPrice = Number(p?.purchase_price) || 0;
              const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p?.unit_price || 0));
              const unitProfit = Math.max(0, sellPrice - costPrice);
              totalMerchandiseProfit += (unitProfit * (Number(it.quantity) || 1));
            }
          }

          if (totalMerchandiseProfit > 0) {
            const commEarned = Math.round(((totalMerchandiseProfit * salesPct) / 100) * 100) / 100;
            await db.runAsync(`
              INSERT INTO employee_commissions (
                employee_id, user_id, transaction_type, reference_id, reference_number,
                customer_name, transaction_amount, commission_rate, commission_amount, notes
              ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
            `, [
              employee.id,
              user.id,
              invoiceId,
              invoiceNumber,
              customerName || '',
              totalMerchandiseProfit,
              salesPct,
              commEarned,
              `عمولة أرباح مبيعات عامة (${salesPct}%) على فاتورة ${invoiceNumber} (صافي ربح: ${totalMerchandiseProfit} ج.م)`
            ]);
          }
        } else {
          // Default: Calculate from gross merchandise sales
          if (totalAmount > 0) {
            const merchandiseTotal = Math.max(0, totalAmount - (serviceFee || 0));
            if (merchandiseTotal > 0) {
              const commEarned = Math.round(((merchandiseTotal * salesPct) / 100) * 100) / 100;
              await db.runAsync(`
                INSERT INTO employee_commissions (
                  employee_id, user_id, transaction_type, reference_id, reference_number,
                  customer_name, transaction_amount, commission_rate, commission_amount, notes
                ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
              `, [
                employee.id,
                user.id,
                invoiceId,
                invoiceNumber,
                customerName || '',
                merchandiseTotal,
                salesPct,
                commEarned,
                `عمولة مبيعات عامة (${salesPct}%) على فاتورة ${invoiceNumber} (مبيعات: ${merchandiseTotal} ج.م)`
              ]);
            }
          }
        }
      }
    } else if (commTarget === 'department_sales' || commTarget === 'department_sales_and_work_orders') {
      const salesPct = Number(employee.sales_commission_percentage) || 0;
      const targetDept = (employee.target_department || '').trim();
      if (salesPct > 0 && targetDept && items && items.length > 0) {
        let eligibleAmount = 0;
        for (const it of items) {
          const p = await db.getAsync('SELECT department, category, subcategory, unit_price, purchase_price FROM products WHERE id = ?', [it.product_id]);
          if (p) {
            const matches = 
              (p.department && p.department.trim() === targetDept) ||
              (p.category && p.category.trim() === targetDept) ||
              (p.subcategory && p.subcategory.trim() === targetDept);
            if (matches) {
              if (calcBase === 'profit') {
                const costPrice = Number(p.purchase_price) || 0;
                const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0));
                const unitProfit = Math.max(0, sellPrice - costPrice);
                eligibleAmount += (unitProfit * (Number(it.quantity) || 1));
              } else {
                eligibleAmount += (Number(it.quantity) * Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0)));
              }
            }
          }
        }

        if (eligibleAmount > 0) {
          const commEarned = Math.round(((eligibleAmount * salesPct) / 100) * 100) / 100;
          const baseLabel = calcBase === 'profit' ? 'أرباح' : 'مبيعات';
          await db.runAsync(`
            INSERT INTO employee_commissions (
              employee_id, user_id, transaction_type, reference_id, reference_number,
              customer_name, transaction_amount, commission_rate, commission_amount, notes
            ) VALUES (?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?)
          `, [
            employee.id,
            user.id,
            invoiceId,
            invoiceNumber,
            customerName || '',
            eligibleAmount,
            salesPct,
            commEarned,
            `عمولة ${baseLabel} لقسم [${targetDept}] (${salesPct}%) على فاتورة ${invoiceNumber} (${baseLabel}: ${eligibleAmount} ج.م)`
          ]);
        }
      }
    }

    // 2. Work Order / Service Commission
    if (commTarget === 'work_orders' || commTarget === 'both' || commTarget === 'department_sales_and_work_orders' || commTarget === 'item_commissions_and_work_orders') {
      const fee = Number(serviceFee) || 0;
      if (isServiceOrder || fee > 0) {
        const commType = employee.work_order_commission_type || 'percentage';
        const commVal = Number(employee.work_order_commission_value) || 0;
        let commEarned = 0;
        let rateLabel = '';

        if (commType === 'percentage') {
          commEarned = (fee * commVal) / 100;
          rateLabel = `${commVal}%`;
        } else if (commType === 'fixed_amount') {
          commEarned = commVal;
          rateLabel = `${commVal} ج.م ثابت`;
        } else if (commType === 'item_commissions') {
          if (items && items.length > 0) {
            for (const it of items) {
              const p = await db.getAsync(
                'SELECT id, name, unit_price, purchase_price, item_type, commission_type, commission_value, commission_base FROM products WHERE id = ?',
                [it.product_id]
              );
              if (p && p.item_type === 'service' && p.commission_value > 0 && p.commission_type !== 'none') {
                const qty = Number(it.quantity) || 1;
                const sellPrice = Number(it.unit_price !== undefined ? it.unit_price : (p.unit_price || 0));
                const { amount: lineComm } = computeProductLineCommission({ product: p, quantity: qty, sellPrice });
                commEarned += lineComm;
              }
            }
          }
          rateLabel = 'حسب عمولة خدمات الصيانة';
        } else {
          commEarned = commVal;
          rateLabel = `${commVal} ج.م`;
        }

        if (commEarned > 0) {
          await db.runAsync(`
            INSERT INTO employee_commissions (
              employee_id, user_id, transaction_type, reference_id, reference_number,
              customer_name, transaction_amount, commission_rate, commission_amount, notes
            ) VALUES (?, ?, 'work_order', ?, ?, ?, ?, ?, ?, ?)
          `, [
            employee.id,
            user.id,
            invoiceId,
            invoiceNumber,
            customerName || '',
            fee,
            commVal,
            commEarned,
            `عمولة أمر شغل وخدمة صيانة (${rateLabel}) على فاتورة ${invoiceNumber}`
          ]);
        }
      }
    }
  } catch (err) {
    console.error('Error calculating employee commission:', err);
  }
}


// POST /api/invoices (Rep creates an invoice)
router.post('/', verifyToken, async (req, res) => {
  const { customer_id, items, payment_status, notes, lat, lng, sale_type = 'retail', customer_location_id, customer_location_name, customer_location_address } = req.body;
  // items: [{ product_id, quantity }]

  if (!customer_id) {
    return res.status(400).json({ success: false, message: 'يرجى اختيار العميل المسند إليك' });
  }

  try {
    // 1. Get active trip for this rep
    const trip = await db.getAsync(
      `SELECT * FROM trips WHERE rep_id = ? AND status = 'in_progress'`,
      [req.user.id]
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

        // Check custody remaining for this rep in this trip
        const custodyItem = await db.getAsync(
          'SELECT quantity_given, quantity_sold FROM trip_items WHERE trip_id = ? AND product_id = ?',
          [trip.id, pId]
        );

        if (!custodyItem) {
          return res.status(400).json({ success: false, message: `المنتج (${product.name}) غير موجود في عهدتك المسلمة` });
        }

        const remainingInCustody = custodyItem.quantity_given - custodyItem.quantity_sold;
        if (qty > remainingInCustody) {
          return res.status(400).json({
            success: false,
            message: `الكمية المطلوبة من (${product.name}) هي ${qty}، بينما المتبقي معك في العهدة هو ${remainingInCustody} فقط`
          });
        }

        // If product has serial tracking, validate rep's custody serials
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

            const serialRecord = await db.getAsync(
              "SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ? AND used_trip_id = ? AND status = 'with_rep'",
              [pId, sn, trip.id]
            );

            if (!serialRecord) {
              return res.status(400).json({
                success: false,
                message: `السيريال (${sn}) غير موجود في عهدتك الحالية للصنف (${product.name}) أو تم تسليمه مسبقاً`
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
          discount_amount: dAmount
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

      const invoiceResult = await tx.runAsync(
        `INSERT INTO invoices 
         (invoice_number, trip_id, rep_id, customer_id, total_amount, subtotal, discount_amount, discount_request_id, discount_notes, payment_status, paid_amount, remaining_amount, payment_method, due_date, lat_at_sale, lng_at_sale, notes, service_fee, device_model, serial_number, maintenance_notes, sale_type, customer_location_id, customer_location_name, customer_location_address)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          resolvedLocAddress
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
            const sUpd = await tx.runAsync(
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

// POST /api/invoices/direct (Direct POS Sale from Warehouse / Store)
router.post('/direct', verifyToken, requireAdminOrPermission('sales', 'work-plan', 'customer-offers'), async (req, res) => {
  const {
    customer_id,
    items,
    sale_type = 'retail',
    discount_amount = 0,
    discount_notes = '',
    payment_method = 'cash',
    payment_status = 'paid',
    paid_amount,
    due_date,
    notes = '',
    service_fee = 0,
    device_model = '',
    serial_number = '',
    customer_location_id,
    customer_location_name,
    customer_location_address,
    confirmed_reserved_stock = false,
    action_token,
    invoice_mode = 'regular',
    stock_source = 'main',
    vehicle_id = null
  } = req.body;

  if (!items || !items.length) {
    return res.status(400).json({ success: false, message: 'يرجى إضافة أصناف إلى الفاتورة' });
  }

  try {
    // 1. Resolve or create customer
    let targetCustomerId = customer_id ? Number(customer_id) : null;
    let customerRecord = null;

    if (targetCustomerId) {
      customerRecord = await db.getAsync('SELECT * FROM customers WHERE id = ?', [targetCustomerId]);
    }

    if (!customerRecord) {
      // Find or create default generic walk-in cash customer
      let walkIn = await db.getAsync("SELECT * FROM customers WHERE name = 'عميل نقدي عام'");
      if (!walkIn) {
        const insertRes = await db.runAsync(
          "INSERT INTO customers (name, business_name, phone, address, balance) VALUES ('عميل نقدي عام', 'مبيعات نقدية مباشرة', '01000000000', 'المعرض / المحل', 0)"
        );
        walkIn = await db.getAsync('SELECT * FROM customers WHERE id = ?', [insertRes.lastID]);
      }
      customerRecord = walkIn;
      targetCustomerId = walkIn.id;
    }

    // 2. Resolve Stock Source (Main Warehouse vs Side Vehicle for Work Orders) & Validate items
    const isWorkOrderMode = invoice_mode === 'work_order';
    const requestedStockSource = (isWorkOrderMode && stock_source === 'vehicle') ? 'vehicle' : 'main';
    let resolvedVehId = null;
    let resolvedVehName = '';

    if (requestedStockSource === 'vehicle') {
      if (!vehicle_id) {
        return res.status(400).json({ success: false, message: 'يرجى تحديد العربية المراد خصم الكمية منها لأمر الشغل' });
      }
      resolvedVehId = await resolveSideVehicleId(vehicle_id, db);
      const vehRow = await db.getAsync('SELECT id, name, plate_number FROM side_warehouses WHERE id = ?', [resolvedVehId]);
      resolvedVehName = vehRow ? `${vehRow.name}${vehRow.plate_number ? ` (${vehRow.plate_number})` : ''}` : '';
    }

    const safeServiceFeeDirect = Number(service_fee || 0);
    if (!Number.isFinite(safeServiceFeeDirect) || safeServiceFeeDirect < 0) {
      return res.status(400).json({ success: false, message: 'قيمة رسوم الخدمة غير صالحة (يجب أن تكون 0 أو أكبر)' });
    }
    let grossSubtotal = safeServiceFeeDirect;
    let directItemsDiscountSum = 0;
    const consumedActionRequestIds = [];
    const validatedItems = [];

    for (const item of items) {
      const pId = Number(item.product_id);
      const qty = Number(item.quantity);

      if (!Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ success: false, message: 'كمية الصنف يجب أن تكون عدداً صحيحاً أكبر من الصفر' });
      }

      const product = await db.getAsync('SELECT id, name, code, unit_price, wholesale_price, stock_quantity, item_type, has_serial, department, category, subcategory, installation_fee, installation_rep_commission FROM products WHERE id = ?', [pId]);
      if (!product) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${pId} غير موجود` });
      }

      // Enforce cashier sales department restriction if set
      if (req.user && req.user.role !== 'admin') {
        const userRow = await db.getAsync('SELECT sales_department FROM users WHERE id = ?', [req.user.id]);
        if (userRow?.sales_department) {
          const reqDept = userRow.sales_department.trim();
          const matches = 
            (product.department && product.department.trim() === reqDept) ||
            (product.category && product.category.trim() === reqDept) ||
            (product.subcategory && product.subcategory.trim() === reqDept);
          if (!matches) {
            return res.status(400).json({
              success: false,
              message: `عفواً، حساب الكاشير محدد للبيع من قسم [${reqDept}] فقط، والصنف (${product.name}) غير مصرح لك ببيعه.`
            });
          }
        }
      }

      // Check stock availability (Main Warehouse vs Side Vehicle, except pure service and bundle items which are checked by components)
      if (product.item_type !== 'service' && product.item_type !== 'bundle') {
        if (requestedStockSource === 'vehicle') {
          const vehQty = await getVehicleProductQty(resolvedVehId, pId, db);
          if (vehQty < qty) {
            return res.status(400).json({
              success: false,
              message: `الكمية المتاحة من (${product.name}) في العربية (${resolvedVehName || 'المحددة'}) هي ${vehQty} فقط، والمطلوب ${qty}`
            });
          }
        } else if (product.stock_quantity < qty) {
          return res.status(400).json({
            success: false,
            message: `الكمية المتاحة من (${product.name}) بالمخزن الرئيسي هي ${product.stock_quantity} فقط، والمطلوب ${qty}`
          });
        }
      }

      // Check if selling this quantity from Main Warehouse encroaches upon reserved stock in customer offers
      if (requestedStockSource === 'main' && product.item_type !== 'service' && product.item_type !== 'bundle') {
        const reservedRow = await db.getAsync(`
          SELECT COALESCE(SUM(oi.quantity), 0) as total_reserved,
                 COUNT(DISTINCT o.id) as offers_count,
                 GROUP_CONCAT(DISTINCT o.offer_number) as offer_numbers
          FROM customer_offer_items oi
          JOIN customer_offers o ON oi.offer_id = o.id
          WHERE oi.product_id = ? AND o.status = 'reserved'
        `, [pId]);

        const totalReserved = Number(reservedRow?.total_reserved) || 0;
        const remainingAfterSale = Number(product.stock_quantity) - qty;

        if (totalReserved > 0 && remainingAfterSale <= totalReserved) {
          if (req.user && req.user.role === 'admin') {
            if (!confirmed_reserved_stock) {
              return res.status(200).json({
                success: false,
                requires_admin_confirmation: true,
                reserved_warning: true,
                message: `⚠️ تحذير للمدير: بيع كمية (${qty}) من الصنف "${product.name}" سيجعل الرصيد المتبقي بالمخزن (${remainingAfterSale}) مخصصاً بالكامل للكمية المحجوزة في عروض الأسعار (إجمالي المحجوز: ${totalReserved} قطعة في العروض: ${reservedRow.offer_numbers || ''}). هل تود المتابعة وتأكيد البيع على مسؤوليتك؟`,
                product_id: product.id,
                product_name: product.name,
                stock_quantity: product.stock_quantity,
                sale_qty: qty,
                remaining_after_sale: remainingAfterSale,
                total_reserved: totalReserved,
                offer_numbers: reservedRow.offer_numbers
              });
            }
          } else {
            // Non-admin user (cashier/rep/employee): must have valid, unused, unexpired approved action token belonging to caller
            const effectiveActionToken = req.headers['x-action-token'] || action_token;
            let authorized = false;
            if (effectiveActionToken && typeof effectiveActionToken === 'string') {
              const tokenRecord = await db.getAsync(
                `SELECT * FROM manager_action_requests 
                 WHERE token = ? AND user_id = ? AND action_type = 'sell_reserved_stock'
                   AND status = 'approved' AND consumed_at IS NULL AND resource_id = ?
                   AND datetime(resolved_at, '+30 minutes') >= datetime('now')`,
                [effectiveActionToken.trim(), req.user.id, String(pId)]
              );
              if (tokenRecord) {
                authorized = true;
                consumedActionRequestIds.push(tokenRecord.id);
              }
            }

            if (!authorized) {
              return res.status(403).json({
                success: false,
                reserved_stock_blocked: true,
                message: `لا يمكن إتمام البيع: الرصيد المتبقي من الصنف "${product.name}" محجوز لعروض أسعار سارية (محجوز: ${totalReserved} قطعة). يجب أخذ إذن وموافقة المدير العام أولاً للمتابعة.`,
                product_id: product.id,
                product_name: product.name,
                stock_quantity: product.stock_quantity,
                sale_qty: qty,
                total_reserved: totalReserved,
                offers_count: reservedRow.offers_count,
                offer_numbers: reservedRow.offer_numbers
              });
            }
          }
        }
      }

      // Enforce official server prices for non-admins (prevents price tampering on /direct)
      const clientUnitPrice = Number(item.unit_price);
      const effectiveUnitPrice = sale_type === 'wholesale'
        ? (product.wholesale_price && product.wholesale_price > 0 ? Number(product.wholesale_price) : Number(product.unit_price))
        : (req.user.role === 'admin' && item.unit_price !== undefined && item.unit_price !== null && Number.isFinite(clientUnitPrice) && clientUnitPrice >= 0
            ? clientUnitPrice
            : Number(product.unit_price));

      // Calculate per-item discount
      const rawItemPrice = qty * effectiveUnitPrice;
      const dType = item.discount_type === 'percent' ? 'percent' : 'fixed';
      let dAmount = 0;
      let dPercent = 0;
      if (dType === 'percent') {
        dPercent = Math.max(0, Math.min(100, Number(item.discount_percent || item.discount || 0) || 0));
        dAmount = Math.round(((rawItemPrice * dPercent) / 100) * 100) / 100;
      } else {
        dAmount = Math.max(0, Number(item.discount_amount !== undefined ? item.discount_amount : (item.discount || 0)) || 0);
        dPercent = rawItemPrice > 0 ? Math.round(((dAmount / rawItemPrice) * 100) * 100) / 100 : 0;
      }
      dAmount = Math.min(rawItemPrice, Math.max(0, dAmount));
      directItemsDiscountSum += dAmount;
      const itemTotal = Math.max(0, rawItemPrice - dAmount);
      grossSubtotal += itemTotal;

      const isBundle = product.item_type === 'bundle';
      let bundleComponents = [];

      // If item is a bundle/basket, validate its internal products and serials
      if (isBundle) {
        bundleComponents = await db.allAsync(`
          SELECT bi.product_id, bi.quantity as bundle_qty, p.name, p.code, p.has_serial, p.stock_quantity, p.item_type
          FROM product_bundle_items bi
          JOIN products p ON bi.product_id = p.id
          WHERE bi.bundle_id = ?
        `, [pId]);

        for (const comp of bundleComponents) {
          const bQty = Number(comp.bundle_qty);
          if (!Number.isFinite(bQty) || bQty <= 0) {
            return res.status(400).json({
              success: false,
              message: `خطأ في تكوين السلة (${product.name}): كمية المكون (${comp.name}) غير صالحة`
            });
          }
          const reqCompQty = bQty * qty;

          // Check warehouse or vehicle stock for this bundle component
          if (comp.item_type !== 'service') {
            if (requestedStockSource === 'vehicle') {
              const compVehQty = await getVehicleProductQty(resolvedVehId, comp.product_id, db);
              if (compVehQty < reqCompQty) {
                return res.status(400).json({
                  success: false,
                  message: `الكمية المتاحة من الصنف (${comp.name}) الموجود داخل سلة (${product.name}) في العربية (${resolvedVehName || 'المحددة'}) غير كافية (المتاح بالعربية: ${compVehQty}، والمطلوب: ${reqCompQty})`
                });
              }
            } else if (comp.stock_quantity < reqCompQty) {
              return res.status(400).json({
                success: false,
                message: `الكمية المتاحة من الصنف (${comp.name}) الموجود داخل سلة (${product.name}) بالمخزن الرئيسي غير كافية (المتاح: ${comp.stock_quantity}، والمطلوب: ${reqCompQty})`
              });
            }
          }

          // If component has serial tracking, validate required serials
          if (Boolean(comp.has_serial)) {
            const rawCompSerials = (item.component_serials && item.component_serials[comp.product_id])
              || (item.bundle_serials && item.bundle_serials[comp.product_id])
              || (item.bundle_components && item.bundle_components.find(c => c.product_id === comp.product_id)?.serial_numbers)
              || [];
            const cleanCompSerials = (Array.isArray(rawCompSerials) ? rawCompSerials : [rawCompSerials])
              .map(s => String(s).trim())
              .filter(Boolean);

            if (cleanCompSerials.length !== reqCompQty) {
              return res.status(400).json({
                success: false,
                message: `الصنف (${comp.name}) الموجود داخل سلة (${product.name}) مفعل به نظام السيريال، ويجب تحديد ${reqCompQty} سريالات بدقة (المحدد: ${cleanCompSerials.length})`
              });
            }

            const cSet = new Set();
            for (const sn of cleanCompSerials) {
              if (cSet.has(sn)) {
                return res.status(400).json({
                  success: false,
                  message: `السيريال (${sn}) مكرر في سلة (${product.name}) للصنف (${comp.name})`
                });
              }
              cSet.add(sn);

              const sRec = await db.getAsync(
                'SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ?',
                [comp.product_id, sn]
              );
              if (!sRec) {
                return res.status(400).json({
                  success: false,
                  message: `السيريال (${sn}) غير مسجل بالنظام للصنف (${comp.name}) بسلة (${product.name})`
                });
              }
              if (sRec.status !== 'in_stock') {
                return res.status(400).json({
                  success: false,
                  message: `السيريال (${sn}) للصنف (${comp.name}) بسلة (${product.name}) غير متاح للبيع (حالته: ${sRec.status})`
                });
              }
              if (requestedStockSource === 'vehicle') {
                if (sRec.warehouse !== 'side') {
                  return res.status(400).json({
                    success: false,
                    message: `السيريال (${sn}) للصنف (${comp.name}) بسلة (${product.name}) موجود في المقر الرئيسي وليس في العربية المحددة (${resolvedVehName || ''})`
                  });
                }
                if (sRec.side_warehouse_id && Number(sRec.side_warehouse_id) !== Number(resolvedVehId)) {
                  return res.status(400).json({
                    success: false,
                    message: `السيريال (${sn}) للصنف (${comp.name}) موجود في عربية أخرى غير العربية المحددة (${resolvedVehName || ''})`
                  });
                }
              } else if (sRec.warehouse === 'side') {
                return res.status(400).json({
                  success: false,
                  message: `السيريال (${sn}) للصنف (${comp.name}) بسلة (${product.name}) موجود بالمخزن الجانبي/العربية، يرجى اختيار الخصم من العربية أو نقله للمقر أولاً`
                });
              }
            }
            comp.selected_serials = cleanCompSerials;
          }
        }
      }

      const rawSerials = Array.isArray(item.serial_numbers) 
        ? item.serial_numbers 
        : (item.serials_text ? item.serials_text.split(/[\n,]+/).map(s => s.trim()).filter(Boolean) : []);
      const cleanSerials = rawSerials.map(s => String(s).trim()).filter(Boolean);

      if (!isBundle && Boolean(product.has_serial) && cleanSerials.length !== qty) {
        return res.status(400).json({
          success: false,
          message: `الصنف (${product.name}) مفعل به نظام السيريال، ويجب تحديد ${qty} سيريال بدقة للبيع (المحدد: ${cleanSerials.length})`
        });
      }

      if (!isBundle && cleanSerials.length > 0) {
        const serialSet = new Set();
        for (const sn of cleanSerials) {
          if (serialSet.has(sn)) {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) مكرر في الفاتورة للصنف (${product.name})`
            });
          }
          serialSet.add(sn);

          const serialRecord = await db.getAsync(
            'SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ?',
            [pId, sn]
          );

          if (!serialRecord) {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) لا يخص هذا الصنف (${product.name}) أو غير مسجل بالنظام`
            });
          }

          if (serialRecord.status !== 'in_stock') {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) للصنف (${product.name}) غير متاح للبيع (حالته: ${serialRecord.status === 'sold' ? 'مباع مسبقاً' : serialRecord.status})`
            });
          }

          if (requestedStockSource === 'vehicle') {
            if (serialRecord.warehouse !== 'side') {
              return res.status(400).json({
                success: false,
                message: `السيريال (${sn}) للصنف (${product.name}) موجود في المقر الرئيسي وليس في العربية المحددة (${resolvedVehName || ''})`
              });
            }
            if (serialRecord.side_warehouse_id && Number(serialRecord.side_warehouse_id) !== Number(resolvedVehId)) {
              return res.status(400).json({
                success: false,
                message: `السيريال (${sn}) للصنف (${product.name}) مسجل في عربية أخرى غير العربية المحددة (${resolvedVehName || ''})`
              });
            }
          } else if (serialRecord.warehouse === 'side') {
            return res.status(400).json({
              success: false,
              message: `السيريال (${sn}) موجود في المخزن الجانبي/العربية، برجاء اختيار الخصم من العربية أو تحويله للمقر الرئيسي أولاً`
            });
          }
        }
      }

      validatedItems.push({
        product_id: pId,
        product_name: product.name,
        product_code: product.code,
        quantity: qty,
        unit_price: effectiveUnitPrice,
        total_price: itemTotal,
        item_type: product.item_type,
        installation_fee: Number(product.installation_fee || 0),
        installation_rep_commission: Number(product.installation_rep_commission || 0),
        serial_numbers: cleanSerials,
        discount_type: dType,
        discount_percent: dPercent,
        discount_amount: dAmount,
        is_bundle: isBundle ? 1 : 0,
        bundle_components: isBundle ? bundleComponents : null
      });
    }

    if (validatedItems.length === 0 && Number(service_fee || 0) <= 0) {
      return res.status(400).json({ success: false, message: 'يرجى تحديد كميات صالحة للمنتجات المباعة' });
    }

    // 3. Discount calculation & Non-Admin Approval Validation (includes per-item discounts & atomic usage)
    const requestedDiscount = Math.max(0, Number(discount_amount) || 0);
    const totalRequestedDirectDiscount = requestedDiscount + directItemsDiscountSum;
    const { discount_request_id } = req.body;
    let consumeDirectDiscountId = null;

    if (totalRequestedDirectDiscount > 0 && req.user.role !== 'admin') {
      if (!discount_request_id) {
        return res.status(403).json({
          success: false,
          require_discount_approval: true,
          message: 'يتطلب تطبيق الخصم على الفاتورة موافقة مسبقة من المدير العام.'
        });
      }

      const discReq = await db.getAsync(
        `SELECT * FROM discount_requests
         WHERE id = ? AND rep_id = ? AND status IN ('approved', 'modified')
           AND (customer_id IS NULL OR customer_id = ?)`,
        [discount_request_id, req.user.id, targetCustomerId]
      );

      if (!discReq) {
        return res.status(403).json({
          success: false,
          require_discount_approval: true,
          message: 'طلب الخصم غير موجود أو غير مخصص لهذا العميل أو تم استخدامه مسبقاً.'
        });
      }

      const maxAllowed = Number(discReq.approved_discount !== null ? discReq.approved_discount : discReq.requested_discount);
      if (totalRequestedDirectDiscount > maxAllowed + 0.01) {
        return res.status(403).json({
          success: false,
          message: `قيمة الخصم المدخلة (${totalRequestedDirectDiscount} ج.م) تتجاوز القيمة المعتمدة من المدير (${maxAllowed} ج.م)`
        });
      }
      consumeDirectDiscountId = discReq.id;
    }

    const appliedDiscount = Math.min(requestedDiscount, grossSubtotal);
    const netTotal = Math.max(0, grossSubtotal - appliedDiscount);

    // 4. Payment calculations
    const finalPaymentStatus = payment_status || 'paid';
    let paidAmt = netTotal;
    let remainingAmt = 0;

    if (finalPaymentStatus === 'credit') {
      paidAmt = 0;
      remainingAmt = netTotal;
    } else if (finalPaymentStatus === 'partial') {
      paidAmt = Math.max(0, Math.min(netTotal, Number(paid_amount) || 0));
      remainingAmt = Math.max(0, netTotal - paidAmt);
    } else {
      paidAmt = netTotal;
      remainingAmt = 0;
    }

    // 5. Generate unique invoice number: INV-POS-YYYYMMDD-RANDOM
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const invoiceNumber = `INV-POS-${dateStr}-${rand}`;

    // Ensure system trip 0 exists for direct POS sales
    const defaultTrip = await db.getAsync('SELECT id FROM trips WHERE id = 0');
    if (!defaultTrip) {
      await db.runAsync("INSERT OR IGNORE INTO trips (id, rep_id, status, notes) VALUES (0, ?, 'completed', 'مبيعات الكاشير المباشرة')", [req.user.id]);
    }

    // Resolve customer location for direct sale
    let directLocId = customer_location_id ? Number(customer_location_id) : null;
    let directLocName = customer_location_name || null;
    let directLocAddress = customer_location_address || null;

    if (directLocId) {
      const loc = await db.getAsync('SELECT * FROM customer_locations WHERE id = ?', [directLocId]);
      if (loc) {
        directLocName = directLocName || loc.name;
        directLocAddress = directLocAddress || loc.address;
      }
    } else if (targetCustomerId) {
      const defLoc = await db.getAsync('SELECT * FROM customer_locations WHERE customer_id = ? AND is_default = 1', [targetCustomerId]);
      if (defLoc) {
        directLocId = defLoc.id;
        directLocName = defLoc.name;
        directLocAddress = defLoc.address;
      } else if (customerRecord) {
        directLocName = 'المقر الرئيسي';
        directLocAddress = customerRecord.address || '';
      }
    }

    const isAdminIssuer = req.user && req.user.role === 'admin';
    const workOrderRequestStatus = isWorkOrderMode ? (isAdminIssuer ? 'ready' : 'pending_approval') : null;

    // 6-8. Insert Invoice, consume approvals, deduct stock/serials & update customer balance inside an atomic transaction
    const invoiceId = await db.runInTransaction(async (tx) => {
      if (consumeDirectDiscountId) {
        const dRes = await tx.runAsync(
          "UPDATE discount_requests SET status = 'used' WHERE id = ? AND status IN ('approved', 'modified')",
          [consumeDirectDiscountId]
        );
        if ((dRes?.changes || 0) !== 1) {
          throw new Error('تم استخدام طلب الخصم المعتمد مسبقاً');
        }
      }

      for (const actId of [...new Set(consumedActionRequestIds)]) {
        const aRes = await tx.runAsync(
          `UPDATE manager_action_requests SET status = 'used', consumed_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'approved' AND consumed_at IS NULL`,
          [actId]
        );
        if ((aRes?.changes || 0) !== 1) {
          throw new Error('إذن بيع الرصيد المحجوز تم استخدامه مسبقاً');
        }
      }

      const invoiceResult = await tx.runAsync(
        `INSERT INTO invoices 
         (invoice_number, trip_id, rep_id, customer_id, total_amount, subtotal, discount_amount, discount_notes, payment_status, paid_amount, remaining_amount, payment_method, due_date, notes, service_fee, device_model, serial_number, is_direct_sale, sale_type, customer_location_id, customer_location_name, customer_location_address, invoice_mode, work_order_request_status, stock_source, vehicle_id, vehicle_name)
         VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceNumber,
          req.user.id,
          targetCustomerId,
          netTotal,
          grossSubtotal,
          appliedDiscount,
          discount_notes || '',
          finalPaymentStatus,
          paidAmt,
          remainingAmt,
          payment_method || 'cash',
          due_date || null,
          notes || '',
          Number(service_fee || 0),
          device_model || '',
          serial_number || '',
          sale_type || 'retail',
          directLocId,
          directLocName,
          directLocAddress,
          isWorkOrderMode ? 'work_order' : 'regular',
          workOrderRequestStatus,
          requestedStockSource,
          resolvedVehId,
          resolvedVehName
        ]
      );

      const newInvoiceId = invoiceResult.lastID;

      // 7. Atomic deduction from Main Warehouse OR Side Vehicle stock & serial verification
      for (const vItem of validatedItems) {
        if (vItem.is_bundle && vItem.bundle_components && vItem.bundle_components.length > 0) {
          // Atomic deduction for each component in the bundle
          for (const comp of vItem.bundle_components) {
            const reqCompQty = (Number(comp.bundle_qty) || 1) * vItem.quantity;
            if (comp.item_type !== 'service') {
              if (requestedStockSource === 'vehicle') {
                await adjustVehicleProductStock(resolvedVehId, comp.product_id, -reqCompQty, tx);
              } else {
                const uRes = await tx.runAsync(
                  `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?`,
                  [reqCompQty, comp.product_id, reqCompQty]
                );
                if (uRes.changes === 0) {
                  throw new Error(`عفواً، الكمية المتاحة من الصنف "${comp.name}" داخل سلة "${vItem.product_name}" تم بيعها بواسطة كاشير آخر.`);
                }
              }
            }

            // Atomic update for component serials if any
            if (comp.selected_serials && comp.selected_serials.length > 0) {
              for (const sNum of comp.selected_serials) {
                const sRes = requestedStockSource === 'vehicle'
                  ? await tx.runAsync(
                      `UPDATE product_serials 
                       SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
                       WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)`,
                      [newInvoiceId, `تم البيع ضمن سلة (${vItem.product_name}) من العربية (${resolvedVehName}) بفاتورة ${invoiceNumber}`, sNum.trim(), comp.product_id, resolvedVehId]
                    )
                  : await tx.runAsync(
                      `UPDATE product_serials 
                       SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
                       WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)`,
                      [newInvoiceId, `تم البيع ضمن سلة (${vItem.product_name}) بفاتورة ${invoiceNumber}`, sNum.trim(), comp.product_id]
                    );
                if (sRes.changes === 0) {
                  throw new Error(`عفواً، السيريال (${sNum}) للصنف "${comp.name}" داخل السلة تم بيعه للتو.`);
                }
              }
            }
          }
        } else if (vItem.item_type !== 'service') {
          // Atomic stock deduction for standard product
          if (requestedStockSource === 'vehicle') {
            await adjustVehicleProductStock(resolvedVehId, vItem.product_id, -vItem.quantity, tx);
          } else {
            const updateRes = await tx.runAsync(
              `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?`,
              [vItem.quantity, vItem.product_id, vItem.quantity]
            );
            if (updateRes.changes === 0) {
              throw new Error(`عفواً، الكمية المتاحة من الصنف "${vItem.product_name}" تم بيعها بواسطة كاشير آخر للتو ولم تعد كافية لإتمام هذه الفاتورة.`);
            }
          }
        }

        // Record invoice item
        const serialsStr = (vItem.serial_numbers && vItem.serial_numbers.length > 0)
          ? JSON.stringify(vItem.serial_numbers)
          : null;
        const bundleDataStr = (vItem.is_bundle && vItem.bundle_components)
          ? JSON.stringify(vItem.bundle_components)
          : null;

        await tx.runAsync(
          `INSERT INTO invoice_items 
           (invoice_id, product_id, quantity, unit_price, total_price, serial_numbers, discount_type, discount_percent, discount_amount, is_bundle, bundle_data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newInvoiceId, 
            vItem.product_id, 
            vItem.quantity, 
            vItem.unit_price, 
            vItem.total_price, 
            serialsStr,
            vItem.discount_type || 'fixed',
            vItem.discount_percent || 0,
            vItem.discount_amount || 0,
            vItem.is_bundle || 0,
            bundleDataStr
          ]
        );

        // Atomic update serial numbers for standard product in product_serials table
        if (!vItem.is_bundle && vItem.serial_numbers && vItem.serial_numbers.length > 0) {
          for (const sNum of vItem.serial_numbers) {
            const serialRes = requestedStockSource === 'vehicle'
              ? await tx.runAsync(
                  `UPDATE product_serials 
                   SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
                   WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)`,
                  [newInvoiceId, `تم البيع من العربية (${resolvedVehName}) بفاتورة ${invoiceNumber}`, sNum.trim(), vItem.product_id, resolvedVehId]
                )
              : await tx.runAsync(
                  `UPDATE product_serials 
                   SET status = 'sold', sold_invoice_id = ?, notes = COALESCE(notes || ' ', '') || ?
                   WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)`,
                  [newInvoiceId, `تم البيع بفاتورة ${invoiceNumber}`, sNum.trim(), vItem.product_id]
                );
            if (serialRes.changes === 0) {
              throw new Error(`عفواً، السيريال (${sNum}) للصنف "${vItem.product_name}" تم بيعه بواسطة مستخدم آخر للتو.`);
            }
          }
        }
      }

      // 8. Update customer balance if debt/remaining amount
      if (remainingAmt > 0) {
        await tx.runAsync(
          'UPDATE customers SET balance = balance + ? WHERE id = ?',
          [remainingAmt, targetCustomerId]
        );
      }

      return newInvoiceId;
    });

    // 9. Fetch user & full invoice for response & socket emit
    const rep = await db.getAsync('SELECT name, phone FROM users WHERE id = ?', [req.user.id]);

    const completeInvoice = {
      id: invoiceId,
      invoice_number: invoiceNumber,
      trip_id: 0,
      is_direct_sale: 1,
      sale_type: sale_type === 'wholesale' ? 'wholesale' : 'retail',
      invoice_mode: isWorkOrderMode ? 'work_order' : 'regular',
      work_order_request_status: workOrderRequestStatus,
      stock_source: requestedStockSource,
      vehicle_id: resolvedVehId,
      vehicle_name: resolvedVehName,
      rep_id: req.user.id,
      rep_name: rep?.name || 'الكاشير / الإدارة',
      customer_id: targetCustomerId,
      customer_name: customerRecord.name,
      business_name: customerRecord.business_name,
      customer_phone: customerRecord.phone,
      customer_address: customerRecord.address,
      subtotal: grossSubtotal,
      discount_amount: appliedDiscount,
      total_amount: netTotal,
      paid_amount: paidAmt,
      remaining_amount: remainingAmt,
      payment_method,
      payment_status: finalPaymentStatus,
      service_fee: Number(service_fee || 0),
      device_model: device_model || '',
      serial_number: serial_number || '',
      customer_location_id: directLocId,
      customer_location_name: directLocName,
      customer_location_address: directLocAddress,
      due_date: due_date || null,
      notes: notes || '',
      created_at: new Date().toISOString(),
      items: validatedItems
    };

    // Calculate employee commission if cashier account is linked to an employee
    await calculateAndRecordEmployeeCommission({
      userId: req.user.id,
      invoiceId,
      invoiceNumber,
      customerName: customerRecord?.name || customerRecord?.business_name,
      items: validatedItems,
      totalAmount: netTotal,
      serviceFee: Number(service_fee || 0),
      isServiceOrder: Number(service_fee || 0) > 0
    });

    // Emit live socket event
    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:all-invoices').to('perm:sales').to(`user:${req.user.id}`).emit('new-invoice', completeInvoice);
    }

    // If Non-Admin Cashier converted invoice to Work Order, create Manager Approval Request automatically
    let workOrderRequestId = null;
    if (isWorkOrderMode && !isAdminIssuer) {
      const custDisplay = customerRecord?.business_name || customerRecord?.name || 'عميل';
      const reqTitle = `طلب تنفيذ أمر شغل لفاتورة #${invoiceNumber} (${custDisplay})`;
      const draftPayload = {
        invoice_id: invoiceId,
        invoice_number: invoiceNumber,
        customer_id: targetCustomerId,
        customer_name: customerRecord?.name || '',
        business_name: customerRecord?.business_name || '',
        customer_location_id: directLocId || null,
        customer_location_name: directLocName || '',
        total_amount: netTotal,
        notes: notes || '',
        stock_source: requestedStockSource,
        vehicle_id: resolvedVehId,
        vehicle_name: resolvedVehName,
        items: validatedItems.map(vi => ({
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
          notes || `تحويل فاتورة #${invoiceNumber} لأمر شغل (${custDisplay}) بقيمة ${netTotal} ج.م`,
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
          reason: notes || `تحويل فاتورة #${invoiceNumber} لأمر شغل`,
          status: 'pending',
          new_values: JSON.stringify(draftPayload),
          created_at: new Date().toISOString()
        };
        io.to('role:admin').emit('manager-action-request', reqPayload);
        io.to('role:admin').emit('action-request-new', reqPayload);
      }
    }

    // Check if customer hit their target invoices milestone
    await checkAndTriggerCustomerMilestone(targetCustomerId, io);

    res.status(201).json({
      success: true,
      message: isWorkOrderMode && !isAdminIssuer
        ? 'تم إصدار الفاتورة وإرسال طلب تنفيذ أمر الشغل للمدير العام للموافقة بنجاح'
        : isWorkOrderMode && isAdminIssuer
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

const { db } = require('../config/db');
const { getVehicleProductQty, adjustVehicleProductStock } = require('./vehicleStock');
const {
  calculateAndRecordEmployeeCommission,
  preparePendingTripInvoice,
  commitPendingTripInvoiceInTx,
  finalizeDirectInvoicePostCommit
} = require('./directInvoiceHelper');
const { checkAndTriggerCustomerMilestone } = require('./milestoneHelper');
const { isValidRasterImageDataUrl } = require('./securityHelpers');

/**
 * Validates and prepares a Representative invoice (either direct or pending admin confirmation)
 * without performing any database mutations.
 */
async function validateAndPrepareRepInvoice({ reqUser, body, requireCustomerSignature = false }) {
  const {
    customer_id,
    items,
    payment_status,
    notes,
    lat,
    lng,
    sale_type = 'retail',
    customer_location_id,
    customer_location_name,
    customer_location_address,
    trip_id,
    device_model,
    serial_number,
    technician_notes,
    selected_services = [],
    discount_request_id
  } = body || {};

  if (!customer_id) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: 'يرجى اختيار العميل المسند إليك' } }
    };
  }

  // 1. Get targeted or active in-progress trip for this rep
  const trip = trip_id
    ? await db.getAsync(
        `SELECT t.* FROM trips t
         LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
         WHERE t.id = ? AND (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress'
         LIMIT 1`,
        [reqUser.id, Number(trip_id), reqUser.id, reqUser.id]
      )
    : await db.getAsync(
        `SELECT t.* FROM trips t
         LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
         WHERE (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress'
         ORDER BY t.id DESC LIMIT 1`,
        [reqUser.id, reqUser.id, reqUser.id]
      );

  if (!trip) {
    return {
      earlyResponse: {
        status: 400,
        body: { success: false, message: 'لا يمكنك إصدار فاتورة بدون وجود رحلة وعهدة نشطة جارية' }
      }
    };
  }

  const rawSignature = typeof body?.customer_signature === 'string' ? body.customer_signature.trim() : '';

  // Enforce Customer Site Arrival before Rep can deliver / submit invoice
  if (reqUser && reqUser.role === 'rep') {
    const tcRow = await db.getAsync(
      'SELECT id, arrived_at, status FROM trip_customers WHERE trip_id = ? AND customer_id = ? LIMIT 1',
      [trip.id, Number(customer_id)]
    );
    if (tcRow && !tcRow.arrived_at) {
      return {
        earlyResponse: {
          status: 403,
          body: {
            success: false,
            requires_arrival: true,
            message: 'لا يمكن للمندوب التعديل أو تسليم الفاتورة قبل الوصول إلى مقر العميل وتأكيد الوصول أولاً'
          }
        }
      };
    }
  }
  if (requireCustomerSignature && !isValidRasterImageDataUrl(rawSignature, { allowEmpty: false })) {
    return {
      earlyResponse: {
        status: 400,
        body: { success: false, message: 'لا يمكن إرسال إتمام أمر الشغل للمدير بدون توقيع العميل على الاستلام' }
      }
    };
  }
  if (rawSignature && !isValidRasterImageDataUrl(rawSignature, { allowEmpty: false })) {
    return {
      earlyResponse: {
        status: 400,
        body: { success: false, message: 'صيغة توقيع العميل غير صالحة' }
      }
    };
  }

  const pendingTripInvoicePrepared = await preparePendingTripInvoice(trip, reqUser);
  const hasPendingConvertedInvoice = Boolean(pendingTripInvoicePrepared);

  const hasService =
    trip.category === 'maintenance' ||
    trip.order_type === 'service' ||
    trip.order_type === 'both';

  // Resolve maintenance pricing from DB service table (if selected_services provided) or trip.service_fee
  const serviceDetails = [];
  let serviceFee = hasService ? (Number(trip.service_fee) || 0) : 0;

  if (hasService && Array.isArray(selected_services) && selected_services.length > 0) {
    let computedServiceSum = 0;
    for (const sEntry of selected_services) {
      const svcId = Number(typeof sEntry === 'object' ? (sEntry.id || sEntry.product_id) : sEntry);
      if (!svcId) continue;
      const svcRow = await db.getAsync(
        `SELECT id, code, name, unit_price, wholesale_price, service_type FROM products WHERE id = ? AND item_type = 'service'`,
        [svcId]
      );
      if (!svcRow) {
        return {
          earlyResponse: { status: 400, body: { success: false, message: `خدمة الصيانة رقم ${svcId} غير موجودة` } }
        };
      }
      const svcPrice = sale_type === 'wholesale'
        ? (svcRow.wholesale_price && Number(svcRow.wholesale_price) > 0 ? Number(svcRow.wholesale_price) : Number(svcRow.unit_price))
        : Number(svcRow.unit_price || 0);
      const svcQty = Math.max(1, Number((typeof sEntry === 'object' ? sEntry.quantity : 1) || 1));
      const lineFee = Math.round(svcPrice * svcQty * 100) / 100;
      computedServiceSum += lineFee;
      serviceDetails.push({
        id: svcRow.id,
        code: svcRow.code,
        name: svcRow.name,
        service_type: svcRow.service_type || 'general',
        unit_price: svcPrice,
        quantity: svcQty,
        total_price: lineFee
      });
    }
    serviceFee = Math.round(computedServiceSum * 100) / 100;
  }

  if ((!items || !items.length) && !hasService && !hasPendingConvertedInvoice) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: 'يرجى تحديد كميات المنتجات المباعة' } }
    };
  }

  // 2. Validate custody (trip_items OR assigned vehicle contents OR Main Warehouse catalog) & official Admin DB prices
  let itemsTotal = 0;
  let itemsDiscountSum = 0;
  const validatedItems = [];

  if (items && Array.isArray(items)) {
    for (const item of items) {
      const pId = Number(item.product_id);
      const qty = Number(item.quantity);

      if (!Number.isInteger(qty) || qty <= 0) {
        return {
          earlyResponse: { status: 400, body: { success: false, message: 'الكمية المباعة يجب أن تكون عدداً صحيحاً أكبر من الصفر' } }
        };
      }

      const product = await db.getAsync(
        'SELECT id, name, unit_price, wholesale_price, stock_quantity, has_serial, item_type FROM products WHERE id = ?',
        [pId]
      );
      if (!product || product.item_type === 'service' || product.item_type === 'bundle') {
        return {
          earlyResponse: { status: 400, body: { success: false, message: `المنتج رقم ${pId} غير صالح` } }
        };
      }

      const custodyItem = await db.getAsync(
        'SELECT quantity_given, quantity_sold, from_invoice FROM trip_items WHERE trip_id = ? AND product_id = ?',
        [trip.id, pId]
      );

      let fromVehicleCustody = false;
      let fromMainWarehouse = false;
      if (custodyItem && !custodyItem.from_invoice) {
        const remainingInCustody = custodyItem.quantity_given - custodyItem.quantity_sold;
        if (qty > remainingInCustody) {
          return {
            earlyResponse: {
              status: 400,
              body: {
                success: false,
                message: `الكمية المطلوبة من (${product.name}) هي ${qty}، بينما المتبقي معك في العهدة هو ${remainingInCustody} فقط`
              }
            }
          };
        }
      } else if (trip.vehicle_id && (await getVehicleProductQty(trip.vehicle_id, pId)) >= qty) {
        fromVehicleCustody = true;
      } else {
        const mainAvail = Number(product.stock_quantity || 0);
        if (mainAvail < qty) {
          const vehAvail = trip.vehicle_id ? await getVehicleProductQty(trip.vehicle_id, pId) : 0;
          return {
            earlyResponse: {
              status: 400,
              body: {
                success: false,
                message: `الكمية المطلوبة من (${product.name}) هي ${qty}، بينما المتاح بالمخزن هو ${mainAvail}${trip.vehicle_id ? ` وبالعربية هو ${vehAvail}` : ''}`
              }
            }
          };
        }
        fromMainWarehouse = true;
      }

      let cleanSerials = null;
      if (product.has_serial === 1) {
        if (!item.serial_numbers || !Array.isArray(item.serial_numbers) || item.serial_numbers.length !== qty) {
          return {
            earlyResponse: {
              status: 400,
              body: { success: false, message: `يجب تحديد ${qty} أرقام تسلسلية (سيريالات) لتسليم الصنف (${product.name})` }
            }
          };
        }

        cleanSerials = item.serial_numbers.map(s => String(s).trim());
        const sSet = new Set();
        for (const sn of cleanSerials) {
          if (sSet.has(sn)) {
            return {
              earlyResponse: { status: 400, body: { success: false, message: `السيريال (${sn}) مكرر في فاتورة الصنف (${product.name})` } }
            };
          }
          sSet.add(sn);

          const serialRecord = fromMainWarehouse
            ? await db.getAsync(
                "SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)",
                [pId, sn]
              )
            : fromVehicleCustody
            ? await db.getAsync(
                "SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)",
                [pId, sn, trip.vehicle_id]
              )
            : await db.getAsync(
                "SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ? AND used_trip_id = ? AND status = 'with_rep'",
                [pId, sn, trip.id]
              );

          if (!serialRecord) {
            return {
              earlyResponse: {
                status: 400,
                body: {
                  success: false,
                  message: `السيريال (${sn}) غير موجود في ${fromMainWarehouse ? 'المخزن الرئيسي' : fromVehicleCustody ? 'عهدة العربية' : 'عهدتك الحالية'} للصنف (${product.name}) أو تم تسليمه مسبقاً`
                }
              }
            };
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
        from_vehicle: fromVehicleCustody,
        from_main_warehouse: fromMainWarehouse
      });
    }
  }

  if (validatedItems.length === 0 && !hasService && !hasPendingConvertedInvoice) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: 'يرجى تحديد كميات صالحة للمنتجات أو إتمام الصيانة' } }
    };
  }

  if (hasService && validatedItems.length === 0 && serviceFee <= 0 && !hasPendingConvertedInvoice) {
    return {
      earlyResponse: { status: 400, body: { success: false, message: 'يرجى تحديد قطع غيار مستهلكة أو اختيار خدمة صيانة وتسعيرها' } }
    };
  }

  const safeServiceFee = Math.max(0, Number(serviceFee) || 0);
  const grossSubtotal = itemsTotal + safeServiceFee;

  // 3. Discount approval check
  const requestedDiscount = Math.max(0, Number(body.discount_amount) || 0);
  const totalRequestedDiscount = requestedDiscount + itemsDiscountSum;
  const discReqIdNum = discount_request_id ? Number(discount_request_id) : null;
  let appliedDiscount = 0;
  let discountNotes = '';
  let consumeDiscountReqId = null;

  if (totalRequestedDiscount > 0) {
    if (reqUser.role === 'rep') {
      if (!discReqIdNum) {
        return {
          earlyResponse: { status: 400, body: { success: false, message: 'لا يمكن تطبيق خصم بدون إذن وموافقة مسبقة من الإدارة' } }
        };
      }
      const discReq = await db.getAsync(
        `SELECT * FROM discount_requests 
         WHERE id = ? AND rep_id = ? AND customer_id = ? AND status IN ('approved', 'modified')`,
        [discReqIdNum, reqUser.id, customer_id]
      );
      if (!discReq) {
        return {
          earlyResponse: { status: 400, body: { success: false, message: 'طلب الخصم غير موجود أو لم يتم اعتماده من الإدارة' } }
        };
      }
      const approvedCap = Number(discReq.approved_discount !== null ? discReq.approved_discount : discReq.requested_discount) || 0;
      if (totalRequestedDiscount > approvedCap + 0.01) {
        return {
          earlyResponse: {
            status: 400,
            body: { success: false, message: `قيمة الخصم المطلوبة (${totalRequestedDiscount} ج.م) تتجاوز الحد المعتمد من الإدارة وهو (${approvedCap} ج.م)` }
          }
        };
      }
      appliedDiscount = Math.min(requestedDiscount, grossSubtotal);
      discountNotes = discReq.admin_notes || '';
      consumeDiscountReqId = discReqIdNum;
    } else {
      appliedDiscount = Math.min(requestedDiscount, grossSubtotal);
    }
  }

  const netTotal = Math.max(0, grossSubtotal - appliedDiscount);

  // 4. Payment calculations
  const paymentMethod = body.payment_method || 'cash';
  const normalizedPaymentStatus = ['paid', 'partial', 'credit'].includes(payment_status || 'paid')
    ? (payment_status || 'paid')
    : 'paid';
  let paidAmt = netTotal;
  let remainingAmt = 0;

  if (normalizedPaymentStatus === 'credit') {
    paidAmt = 0;
    remainingAmt = netTotal;
  } else if (normalizedPaymentStatus === 'partial') {
    paidAmt = Math.max(0, Math.min(netTotal, Number(body.paid_amount) || 0));
    remainingAmt = Math.max(0, netTotal - paidAmt);
  }

  // 5. Resolve customer & location details
  const customer = await db.getAsync('SELECT id, name, business_name, phone, address FROM customers WHERE id = ?', [customer_id]);
  if (!customer) {
    return {
      earlyResponse: { status: 404, body: { success: false, message: 'العميل غير موجود' } }
    };
  }
  const rep = await db.getAsync('SELECT id, name, phone FROM users WHERE id = ?', [reqUser.id]);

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

  const finalDeviceModel = device_model !== undefined ? String(device_model || '').trim() : (trip.device_model || '');
  const finalSerialNumber = serial_number !== undefined ? String(serial_number || '').trim() : (trip.serial_number || '');
  const finalTechNotes = technician_notes !== undefined
    ? String(technician_notes || '').trim()
    : (trip.technician_notes || trip.maintenance_notes || '');

  return {
    prepared: {
      trip,
      customer,
      customer_id: Number(customer_id),
      rep,
      repUserId: Number(reqUser.id),
      hasService,
      serviceFee: safeServiceFee,
      serviceDetails,
      validatedItems,
      grossSubtotal,
      appliedDiscount,
      discountRequestId: discReqIdNum,
      consumeDiscountReqId,
      discountNotes,
      netTotal,
      paymentMethod,
      normalizedPaymentStatus,
      paidAmt,
      remainingAmt,
      dueDate: body.due_date || null,
      lat: lat ? Number(lat) : null,
      lng: lng ? Number(lng) : null,
      notes: notes || '',
      saleType: sale_type || 'retail',
      resolvedLocId,
      resolvedLocName,
      resolvedLocAddress,
      deviceModel: finalDeviceModel,
      serialNumber: finalSerialNumber,
      technicianNotes: finalTechNotes,
      customerSignature: rawSignature,
      pendingTripInvoicePrepared
    }
  };
}

/**
 * Atomically commits a prepared Rep invoice, deducts custody/vehicle stock,
 * updates maintenance specs on the trip, records commission, and emits live events.
 */
async function commitRepInvoice({ prepared, io = null }) {
  const {
    trip,
    customer,
    customer_id,
    rep,
    repUserId,
    hasService,
    serviceFee,
    serviceDetails,
    validatedItems,
    grossSubtotal,
    appliedDiscount,
    discountRequestId,
    consumeDiscountReqId,
    discountNotes,
    netTotal,
    paymentMethod,
    normalizedPaymentStatus,
    paidAmt,
    remainingAmt,
    dueDate,
    lat,
    lng,
    notes,
    saleType,
    resolvedLocId,
    resolvedLocName,
    resolvedLocAddress,
    deviceModel,
    serialNumber,
    technicianNotes,
    customerSignature = '',
    pendingTripInvoicePrepared = null
  } = prepared;

  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  const invoiceNumber = `INV-${dateStr}-${rand}`;
  const anyFromVehicle = validatedItems.some(v => v.from_vehicle);
  let committedPendingInv = null;

  const invoiceId = await db.runInTransaction(async (tx) => {
    if (pendingTripInvoicePrepared) {
      committedPendingInv = await commitPendingTripInvoiceInTx({
        tx,
        tripId: trip.id,
        prepared: pendingTripInvoicePrepared
      });
    }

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
       (invoice_number, trip_id, rep_id, customer_id, total_amount, subtotal, discount_amount, discount_request_id, discount_notes, payment_status, paid_amount, remaining_amount, payment_method, due_date, lat_at_sale, lng_at_sale, notes, service_fee, device_model, serial_number, maintenance_notes, sale_type, customer_location_id, customer_location_name, customer_location_address, stock_source, vehicle_id, vehicle_name, customer_signature)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoiceNumber,
        trip.id,
        repUserId,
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
        dueDate,
        lat,
        lng,
        notes,
        serviceFee,
        deviceModel,
        serialNumber,
        technicianNotes,
        saleType,
        resolvedLocId,
        resolvedLocName,
        resolvedLocAddress,
        anyFromVehicle ? 'vehicle' : 'main',
        anyFromVehicle ? trip.vehicle_id : null,
        anyFromVehicle ? (trip.vehicle_name || '') : '',
        customerSignature || ''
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
        `UPDATE trips
         SET maintenance_status = 'delivered',
             device_model = ?,
             serial_number = ?,
             technician_notes = ?,
             service_fee = ?
         WHERE id = ?`,
        [deviceModel, serialNumber, technicianNotes, serviceFee, trip.id]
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
          const sUpd = vItem.from_main_warehouse
            ? await tx.runAsync(
                `UPDATE product_serials
                 SET status = 'sold', sold_invoice_id = ?, used_trip_id = ?, notes = COALESCE(notes || ' ', '') || ?
                 WHERE serial_number = ? AND product_id = ? AND status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL)`,
                [newInvoiceId, trip.id, `تم البيع بأمر شغل فاتورة ${invoiceNumber}`, sNum.trim(), vItem.product_id]
              )
            : vItem.from_vehicle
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
            const err = new Error(`عفواً، السيريال (${sNum}) لم يعد متاحاً بالرصيد المطلوب`);
            err.status = 409;
            throw err;
          }
        }
      }

      if (vItem.from_main_warehouse) {
        const mainUpd = await tx.runAsync(
          `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND (item_type = 'service' OR stock_quantity >= ?)`,
          [vItem.quantity, vItem.product_id, vItem.quantity]
        );
        if (!mainUpd || mainUpd.changes !== 1) {
          const err = new Error(`عفواً، الكمية المتاحة بالمخزن الرئيسي للصنف "${vItem.product_name}" غير كافية لإتمام الفاتورة`);
          err.status = 400;
          throw err;
        }
      } else if (vItem.from_vehicle) {
        await adjustVehicleProductStock(trip.vehicle_id, vItem.product_id, -vItem.quantity, tx);
      } else {
        const custodyUpd = await tx.runAsync(
          `UPDATE trip_items 
           SET quantity_sold = quantity_sold + ? 
           WHERE trip_id = ? AND product_id = ? AND (quantity_given - quantity_sold) >= ?`,
          [vItem.quantity, trip.id, vItem.product_id, vItem.quantity]
        );
        if ((custodyUpd?.changes || 0) !== 1) {
          const err = new Error(`عفواً، الكمية المتبقية في العهدة للصنف "${vItem.product_name}" غير كافية لإتمام الفاتورة`);
          err.status = 400;
          throw err;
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

  const completeInvoice = {
    id: invoiceId,
    invoice_number: invoiceNumber,
    trip_id: trip.id,
    rep_id: repUserId,
    rep_name: rep?.name || '',
    customer_id,
    customer_name: customer?.name || '',
    business_name: customer?.business_name || '',
    customer_phone: customer?.phone || '',
    customer_address: resolvedLocAddress || customer?.address || '',
    subtotal: grossSubtotal,
    discount_amount: appliedDiscount,
    total_amount: netTotal,
    paid_amount: paidAmt,
    remaining_amount: remainingAmt,
    payment_method: paymentMethod,
    payment_status: normalizedPaymentStatus,
    service_fee: serviceFee,
    selected_services: serviceDetails,
    device_model: deviceModel,
    serial_number: serialNumber,
    maintenance_notes: technicianNotes,
    customer_signature: customerSignature || '',
    lat_at_sale: lat,
    lng_at_sale: lng,
    created_at: new Date().toISOString(),
    items: validatedItems
  };

  if (committedPendingInv && pendingTripInvoicePrepared) {
    await finalizeDirectInvoicePostCommit({
      invoiceId: committedPendingInv.invoiceId,
      prepared: pendingTripInvoicePrepared,
      completeInvoice: committedPendingInv.completeInvoice,
      io
    });
  }

  await calculateAndRecordEmployeeCommission({
    userId: repUserId,
    invoiceId,
    invoiceNumber,
    customerName: customer?.name || customer?.business_name,
    items: validatedItems,
    totalAmount: netTotal,
    serviceFee,
    isServiceOrder: hasService
  });

  if (io) {
    io.to('role:admin').to('perm:all-invoices').to('perm:sales').to(`user:${repUserId}`).emit('new-invoice', completeInvoice);
  }

  await checkAndTriggerCustomerMilestone(customer_id, io);

  return completeInvoice;
}

module.exports = {
  validateAndPrepareRepInvoice,
  commitRepInvoice
};

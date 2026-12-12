const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { safeErrorMessage } = require('../utils/securityHelpers');
const { advanceMaintenanceStatus } = require('../utils/workOrderStages');
const jwt = require('jsonwebtoken');
const { verifyToken, hydrateUserFromDb, JWT_SECRET, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');

function calcDistanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
const {
  getCairoTimeData,
  getShiftContext,
  getAttendanceSettings,
  resolveEffectiveShift
} = require('../utils/shiftTime');
const { getVehicleProductQty, adjustVehicleProductStock, computeVehicleStockShortages } = require('../utils/vehicleStock');
const { computeProductLineCommission } = require('../utils/productCommission');
const {
  validateAndPrepareDirectInvoice,
  commitDirectInvoiceInTx,
  finalizeDirectInvoicePostCommit,
  preparePendingTripInvoice,
  commitPendingTripInvoiceInTx
} = require('../utils/directInvoiceHelper');

// Helper: recompute users.is_on_trip (1 if rep has any 'in_progress' trip, else 0)
async function syncRepIsOnTrip(txOrDb, userIds = []) {
  const uniqueIds = [...new Set((userIds || []).map(Number).filter(n => Number.isFinite(n) && n > 0))];
  for (const uid of uniqueIds) {
    const hasActive = await txOrDb.getAsync(`
      SELECT 1 FROM trips t
      LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
      WHERE (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress'
      LIMIT 1
    `, [uid, uid, uid]);
    await txOrDb.runAsync('UPDATE users SET is_on_trip = ? WHERE id = ?', [hasActive ? 1 : 0, uid]);
  }
}

// Helper: load live vehicle custody items & serials for a work order that carries a vehicle
async function getVehicleCustodyItemsForTrip(trip) {
  if (!trip || !trip.vehicle_id) return [];
  const vehId = Number(trip.vehicle_id);
  const vehRows = await db.allAsync(`
    SELECT sws.product_id, sws.quantity,
           p.name as product_name, p.code as product_code, p.unit_price, p.wholesale_price, p.unit, p.has_serial, p.item_type
    FROM side_warehouse_stock sws
    JOIN products p ON p.id = sws.product_id
    WHERE sws.warehouse_id = ? AND sws.quantity > 0 AND (p.item_type IS NULL OR p.item_type != 'service')
    ORDER BY p.name ASC
  `, [vehId]);

  const soldRows = await db.allAsync(`
    SELECT ii.product_id, COALESCE(SUM(ii.quantity), 0) as sold_qty
    FROM invoice_items ii
    JOIN invoices inv ON inv.id = ii.invoice_id
    WHERE inv.trip_id = ? AND COALESCE(inv.stock_source, 'main') = 'vehicle'
    GROUP BY ii.product_id
  `, [trip.id]);
  const soldMap = new Map(soldRows.map(r => [Number(r.product_id), Number(r.sold_qty) || 0]));

  const result = [];
  for (const r of (vehRows || [])) {
    const remQty = Number(r.quantity) || 0;
    const soldQty = soldMap.get(Number(r.product_id)) || 0;
    let availableSerials = [];
    if (Number(r.has_serial) === 1) {
      const sRows = await db.allAsync(
        `SELECT serial_number FROM product_serials
         WHERE product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND side_warehouse_id = ?
         ORDER BY id ASC`,
        [r.product_id, vehId]
      );
      availableSerials = sRows.map(s => s.serial_number);
    }
    result.push({
      id: `veh-${r.product_id}`,
      trip_id: trip.id,
      product_id: r.product_id,
      vehicle_id: vehId,
      source: 'vehicle',
      from_invoice: 0,
      quantity_remaining: remQty,
      quantity_sold: soldQty,
      quantity_given: remQty + soldQty,
      product_name: r.product_name,
      product_code: r.product_code,
      unit_price: r.unit_price,
      wholesale_price: r.wholesale_price,
      unit: r.unit,
      has_serial: r.has_serial,
      available_serials: availableSerials
    });
  }
  return result;
}

// POST /api/trips/dispatch (Admin or authorized deputy dispatches or prepares a Work Order)
router.post('/dispatch', verifyToken, requireAdminOrPermission('work-plan', 'dispatch'), async (req, res) => {
  const { 
    rep_id, 
    assigned_reps = [],
    category = 'maintenance',
    items = [], 
    customer_ids, 
    notes, 
    order_type = 'products', 
    maintenance_notes = '', 
    service_fee = 0,
    device_model = '',
    serial_number = '',
    maintenance_status = 'received',
    customer_location_id = null,
    customer_location_name = null,
    customer_location_address = null,
    vehicle_id = null,
    stock_source = 'main',
    linked_invoice_id = null,
    linked_invoice_number = '',
    pending_invoice_payload = null,
    action_request_id = null,
    initial_status = 'pending_start'
  } = req.body;
  // items: [{ product_id, quantity }]
  // customer_ids: [1, 2, 3] (Optional or Required assigned order destinations)
  // assigned_reps: [{ rep_id, commission_type, commission_value, is_primary }]

  // Normalize repList
  let repList = (Array.isArray(assigned_reps) && assigned_reps.length > 0) ? assigned_reps : [];
  if (repList.length === 0 && rep_id) {
    repList = [{ rep_id: Number(rep_id), is_primary: 1 }];
  }

  if (repList.length === 0) {
    return res.status(400).json({ success: false, message: 'يرجى اختيار المندوب أو المناديب المسند إليهم أمر الشغل' });
  }

  const primaryRepId = Number(repList.find(r => r.is_primary)?.rep_id || repList[0].rep_id);

  if (order_type !== 'service' && category !== 'maintenance' && !linked_invoice_id && !pending_invoice_payload && !vehicle_id && (!items || !items.length)) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد العربية أو تفاصيل الخدمة / الفاتورة لأمر الشغل' });
  }

  try {
    const { dateStr, timeStr } = getCairoTimeData();
    const companySettings = await getAttendanceSettings(db);

    // 1. Validate each rep in repList (multiple simultaneous work orders are allowed)
    for (const r of repList) {
      const repUser = await db.getAsync('SELECT id, name, employee_id, status, employment_type, default_commission_type, default_commission_value, work_start_time, work_end_time FROM users WHERE id = ?', [r.rep_id]);
      if (!repUser) {
        return res.status(404).json({ success: false, message: `المندوب رقم ${r.rep_id} غير موجود بالنظام` });
      }
      if (repUser.status !== 'active') {
        return res.status(400).json({ success: false, message: `حساب المندوب (${repUser.name}) غير نشط حالياً` });
      }

      // If rep is regular salary employee, enforce attendance & leaves
      if (repUser.employment_type !== 'piece_rate') {
        const { startTime, endTime } = resolveEffectiveShift(repUser, companySettings);
        const shiftCtx = getShiftContext({ startTime, endTime, nowDateStr: dateStr, nowTimeStr: timeStr });

        // Check if clocked out for current shift
        const todayAtt = await db.getAsync(`
          SELECT clock_out, status FROM employee_attendance 
          WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
            AND attendance_date = ?
        `, [r.rep_id, repUser.employee_id || 0, shiftCtx.shiftDate]);

        if (todayAtt && todayAtt.clock_out) {
          const outTime = todayAtt.clock_out.includes(' ') ? todayAtt.clock_out.split(' ')[1] : todayAtt.clock_out;
          return res.status(400).json({ 
            success: false, 
            message: `⚠️ المندوب (${repUser.name}) غير متاح حالياً لإسناد أمر شغل لأنه قام بتسجيل الانصراف عن العمل لهذا الدوام (في تمام الساعة ${outTime})!` 
          });
        }

        // Check if on approved leave today
        const activeLeave = await db.getAsync(`
          SELECT reason FROM employee_leaves
          WHERE (user_id = ? OR (employee_id IS NOT NULL AND employee_id = ?))
            AND status = 'approved'
            AND date(?) BETWEEN date(start_date) AND date(end_date)
        `, [r.rep_id, repUser.employee_id || 0, dateStr]);

        if (activeLeave) {
          return res.status(400).json({ 
            success: false, 
            message: `⚠️ المندوب (${repUser.name}) غير متاح حالياً لوجود إجازة رسمية معتمدة له لهذا اليوم!` 
          });
        }
      }
    }

    // Resolve vehicle if specified
    let resolvedVehicleId = vehicle_id ? Number(vehicle_id) : null;
    let resolvedVehicleName = '';
    if (resolvedVehicleId) {
      const veh = await db.getAsync('SELECT id, name, plate_number FROM side_warehouses WHERE id = ?', [resolvedVehicleId]);
      if (!veh) {
        return res.status(400).json({ success: false, message: 'العربية المختارة غير موجودة في المخازن الجانبية' });
      }
      resolvedVehicleName = `${veh.name}${veh.plate_number ? ` (${veh.plate_number})` : ''}`;
    }
    const effectiveStockSource = (stock_source === 'vehicle' && resolvedVehicleId) ? 'vehicle' : 'main';

    // Validate deferred invoice payload without committing or deducting warehouse stock until Work Order completion!
    let preparedInvoiceData = null;
    let normalizedPendingPayloadJson = '';
    if (pending_invoice_payload && !linked_invoice_id) {
      const effectivePendingPayload = {
        ...pending_invoice_payload,
        // Server-authoritative issuer identity: it decides whether catalog pricing is
        // enforced when the deferred invoice is committed, so never trust the client here.
        issuer_user_id: req.user.id,
        issuer_role: req.user.role,
        stock_source: pending_invoice_payload.stock_source || effectiveStockSource,
        vehicle_id: pending_invoice_payload.vehicle_id !== undefined ? pending_invoice_payload.vehicle_id : resolvedVehicleId,
        defer_stock_check: true
      };
      const invCheck = await validateAndPrepareDirectInvoice({
        reqUser: req.user,
        headers: req.headers,
        body: effectivePendingPayload
      });
      if (invCheck.earlyResponse) {
        return res.status(invCheck.earlyResponse.status).json(invCheck.earlyResponse.body);
      }
      preparedInvoiceData = invCheck.prepared;
      normalizedPendingPayloadJson = JSON.stringify(effectivePendingPayload);
    }

    // Verify stock availability & serial numbers for non-invoice custody items
    const serviceFeeNum = Number(service_fee || 0);
    if (!Number.isFinite(serviceFeeNum) || serviceFeeNum < 0) {
      return res.status(400).json({ success: false, message: 'سعر الخدمة غير صالح' });
    }

    for (const item of items) {
      const prod = await db.getAsync('SELECT name, stock_quantity, has_serial, item_type FROM products WHERE id = ?', [item.product_id]);
      if (!prod) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${item.product_id} غير موجود` });
      }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        return res.status(400).json({ success: false, message: `كمية الصنف (${prod.name}) يجب أن تكون عدداً صحيحاً موجباً` });
      }
      if (item.from_invoice) continue;

      const availQty = effectiveStockSource === 'vehicle'
        ? await getVehicleProductQty(resolvedVehicleId, item.product_id)
        : Number(prod.stock_quantity || 0);

      if (prod.item_type !== 'service' && availQty < qty) {
        return res.status(400).json({ 
          success: false, 
          message: effectiveStockSource === 'vehicle'
            ? `الكمية المطلوبة من (${prod.name}) تتجاوز الرصيد المتاح في ${resolvedVehicleName} (${availQty})`
            : `الكمية المطلوبة من (${prod.name}) تتجاوز رصيد المخزن الرئيسي المتاح (${availQty})`
        });
      }

      // If product has serial tracking, validate required serials
      if (prod.has_serial === 1) {
        if (!item.serial_numbers || !Array.isArray(item.serial_numbers) || item.serial_numbers.length !== qty) {
          return res.status(400).json({
            success: false,
            message: `يجب تحديد ${qty} أرقام تسلسلية (سيريالات) للصنف (${prod.name})`
          });
        }

        const sSet = new Set();
        for (const sn of item.serial_numbers) {
          const cleanSn = String(sn).trim();
          if (sSet.has(cleanSn)) {
            return res.status(400).json({
              success: false,
              message: `السيريال (${cleanSn}) مكرر في قائمة الصنف (${prod.name})`
            });
          }
          sSet.add(cleanSn);

          const sRecord = await db.getAsync(
            `SELECT * FROM product_serials WHERE product_id = ? AND serial_number = ?`,
            [item.product_id, cleanSn]
          );

          if (!sRecord) {
            return res.status(400).json({
              success: false,
              message: `السيريال (${cleanSn}) غير مسجل في النظام للصنف (${prod.name})`
            });
          }

          if (sRecord.status !== 'in_stock') {
            return res.status(400).json({
              success: false,
              message: `السيريال (${cleanSn}) للصنف (${prod.name}) غير متاح في المخزن (حالته: ${sRecord.status})`
            });
          }
        }
      }
    }

    // Resolve customer location
    let resCustLocId = customer_location_id ? Number(customer_location_id) : null;
    let resCustLocName = customer_location_name || null;
    let resCustLocAddress = customer_location_address || null;

    if (resCustLocId) {
      const cloc = await db.getAsync('SELECT * FROM customer_locations WHERE id = ?', [resCustLocId]);
      if (cloc) {
        resCustLocName = resCustLocName || cloc.name;
        resCustLocAddress = resCustLocAddress || cloc.address;
      }
    } else if (customer_ids && customer_ids.length > 0) {
      const defLoc = await db.getAsync('SELECT * FROM customer_locations WHERE customer_id = ? AND is_default = 1', [customer_ids[0]]);
      if (defLoc) {
        resCustLocId = defLoc.id;
        resCustLocName = defLoc.name;
        resCustLocAddress = defLoc.address;
      }
    }

    const validCategory = ['maintenance', 'installation', 'setup', 'inspection'].includes(category) 
      ? category 
      : 'maintenance';
    const resolvedInitialStatus = initial_status === 'preparing' ? 'preparing' : 'pending_start';
    const resolvedWoStatus = initial_status === 'preparing' ? 'preparing' : 'pending';

    // Begin atomic transactional work-order creation (DO NOT deduct stock for converted invoices until completion)
    const { tripId } = await db.runInTransaction(async (tx) => {
      const effectiveLinkedInvoiceId = linked_invoice_id ? Number(linked_invoice_id) : null;
      const effectiveLinkedInvoiceNumber = preparedInvoiceData
        ? (preparedInvoiceData.invoiceNumber || (linked_invoice_number ? String(linked_invoice_number).trim() : ''))
        : (linked_invoice_number ? String(linked_invoice_number).trim() : '');

      const tripResult = await tx.runAsync(
        `INSERT INTO trips (
          rep_id, status, work_order_status, category, notes, order_type, 
          maintenance_notes, service_fee, total_amount, device_model, serial_number, 
          maintenance_status, customer_location_id, customer_location_name, customer_location_address,
          assigned_reps_json, vehicle_id, vehicle_name, stock_source, linked_invoice_id, linked_invoice_number, pending_invoice_payload
        ) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          primaryRepId,
          resolvedInitialStatus,
          resolvedWoStatus,
          validCategory,
          notes || '', 
          order_type, 
          maintenance_notes || '', 
          serviceFeeNum,
          serviceFeeNum,
          device_model ? String(device_model).trim() : '',
          serial_number ? String(serial_number).trim() : '',
          maintenance_status || 'received',
          resCustLocId,
          resCustLocName,
          resCustLocAddress,
          JSON.stringify(repList),
          resolvedVehicleId,
          resolvedVehicleName,
          effectiveStockSource,
          effectiveLinkedInvoiceId,
          effectiveLinkedInvoiceNumber,
          normalizedPendingPayloadJson
        ]
      );
      const newTripId = tripResult.lastID;

      if (effectiveLinkedInvoiceId) {
        await tx.runAsync(
          `UPDATE invoices SET linked_work_order_id = ?, work_order_request_status = 'converted' WHERE id = ?`,
          [newTripId, Number(effectiveLinkedInvoiceId)]
        );
      }

      if (action_request_id) {
        await tx.runAsync(
          `UPDATE manager_action_requests
           SET status = 'used',
               consumed_at = CURRENT_TIMESTAMP,
               resource_id = CASE WHEN resource_id = 'deferred' OR resource_id = '' OR resource_id IS NULL THEN COALESCE(?, resource_id) ELSE resource_id END
           WHERE id = ? AND consumed_at IS NULL`,
          [effectiveLinkedInvoiceId ? String(effectiveLinkedInvoiceId) : `WO-${newTripId}`, Number(action_request_id)]
        );
      }

      // Insert Trip Items & deduct from chosen warehouse/vehicle stock (skip from_invoice items)
      for (const item of items) {
        const qty = Number(item.quantity);
        const isFromInvoice = Boolean(item.from_invoice);
        const cleanSerials = (item.serial_numbers && Array.isArray(item.serial_numbers))
          ? item.serial_numbers.map(s => String(s).trim())
          : null;
        const serialsJson = cleanSerials && cleanSerials.length > 0 ? JSON.stringify(cleanSerials) : null;

        await tx.runAsync(
          `INSERT INTO trip_items (trip_id, product_id, quantity_given, quantity_sold, quantity_returned, difference, serial_numbers, from_invoice)
           VALUES (?, ?, ?, ?, 0, 0, ?, ?)`,
          [newTripId, item.product_id, qty, isFromInvoice ? qty : 0, serialsJson, isFromInvoice ? 1 : 0]
        );

        if (!isFromInvoice) {
          if (effectiveStockSource === 'vehicle' && resolvedVehicleId) {
            await adjustVehicleProductStock(resolvedVehicleId, item.product_id, -qty, tx);
          } else {
            const stockUpd = await tx.runAsync(
              `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND (item_type = 'service' OR stock_quantity >= ?)`,
              [qty, item.product_id, qty]
            );
            if (!stockUpd || stockUpd.changes !== 1) {
              const err = new Error(`رصيد المخزن غير كافٍ للصنف رقم ${item.product_id}`);
              err.status = 400;
              throw err;
            }
          }

          // Update product_serials to 'with_rep' atomically
          if (cleanSerials && cleanSerials.length > 0) {
            for (const sn of cleanSerials) {
              const serialUpd = await tx.runAsync(
                `UPDATE product_serials 
                 SET status = 'with_rep', used_trip_id = ?, notes = COALESCE(notes || ' ', '') || ?
                 WHERE product_id = ? AND serial_number = ? AND status = 'in_stock'`,
                [newTripId, `خرج في عهدة أمر شغل #${newTripId}`, item.product_id, sn]
              );
              if (!serialUpd || serialUpd.changes !== 1) {
                const err = new Error(`السيريال (${sn}) لم يعد متاحاً بالمخزن`);
                err.status = 409;
                throw err;
              }
            }
          }
        }
      }

      // Insert Assigned Trip Customers if specified by Admin
      if (customer_ids && Array.isArray(customer_ids)) {
        for (const cId of customer_ids) {
          await tx.runAsync(
            `INSERT INTO trip_customers (trip_id, customer_id, status, customer_location_id, customer_location_name, customer_location_address) VALUES (?, ?, 'pending', ?, ?, ?)`,
            [newTripId, cId, resCustLocId, resCustLocName, resCustLocAddress]
          );
        }
      }

      // Insert multi-reps into trip_reps junction table and calculate estimated commissions
      for (const r of repList) {
        const repUser = await tx.getAsync('SELECT default_commission_type, default_commission_value FROM users WHERE id = ?', [r.rep_id]);
        const cType = r.commission_type || repUser?.default_commission_type || 'fixed';
        const cVal = Number(r.commission_value !== undefined ? r.commission_value : (repUser?.default_commission_value || 0));
        const estAmount = cType === 'percent' ? ((serviceFeeNum * cVal) / 100) : cVal;
        const isPrimary = (r.rep_id === primaryRepId || r.is_primary) ? 1 : 0;

        await tx.runAsync(
          `INSERT INTO trip_reps (trip_id, rep_id, commission_type, commission_value, commission_amount, is_primary, is_settled)
           VALUES (?, ?, ?, ?, ?, ?, 0)`,
          [newTripId, r.rep_id, cType, cVal, estAmount, isPrimary]
        );
      }

      await syncRepIsOnTrip(tx, repList.map(r => r.rep_id));

      return { tripId: newTripId };
    });

    const vehicleShortages = (effectiveStockSource === 'vehicle' && resolvedVehicleId)
      ? (await computeVehicleStockShortages({
          vehicleId: resolvedVehicleId,
          pendingInvoicePayload: normalizedPendingPayloadJson || null,
          extraItems: items,
          executor: db
        })).shortages
      : [];

    const io = req.app.get('io');

    // Real-time notifications scoped to admins, ops staff, and assigned reps
    if (io) {
      const repIds = repList.map(r => r.rep_id);
      let dispatchEmitter = io.to('role:admin').to('perm:active-trips').to('perm:work-plan').to('perm:dispatch');
      for (const rId of repIds) {
        dispatchEmitter = dispatchEmitter.to(`user:${rId}`);
      }
      dispatchEmitter.emit('trip-dispatched', { 
        tripId, 
        rep_id: primaryRepId, 
        rep_ids: repIds, 
        category: validCategory, 
        status: resolvedInitialStatus,
        vehicle_shortages: vehicleShortages
      });

      const shortageItemsText = vehicleShortages.length > 0
        ? vehicleShortages.map(s => `${s.product_name} × ${s.shortage_qty}${s.has_serial ? ' (بسيريال)' : ''}`).join('، ')
        : '';

      for (const rId of repIds) {
        io.to(`user:${rId}`).emit(`rep-notification-${rId}`, {
          type: resolvedInitialStatus === 'preparing' ? 'work_order_preparing' : 'work_order_dispatched',
          tripId,
          category: validCategory,
          status: resolvedInitialStatus,
          vehicle_shortages: vehicleShortages,
          message: resolvedInitialStatus === 'preparing'
            ? (vehicleShortages.length > 0
                ? `يوجد أمر شغل جديد (#أمر-${tripId}) يجب تجهيزه — نقص بالعربية (${resolvedVehicleName}) مطلوب تحويله من المقر: ${shortageItemsText}`
                : `يوجد أمر شغل جديد (#أمر-${tripId}) يجب تجهيزه الآن وتأكيد قطع العربية`)
            : `تم إسناد أمر شغل جديد لك (#${tripId})`
        });

        if (vehicleShortages.length > 0) {
          io.to(`user:${rId}`).emit(`rep-notification-${rId}`, {
            type: 'vehicle_stock_shortage_transfer',
            tripId,
            vehicle_id: resolvedVehicleId,
            vehicle_name: resolvedVehicleName,
            shortages: vehicleShortages,
            message: `📦 إشعار تحويل بضاعة للعربية (${resolvedVehicleName || `#${resolvedVehicleId}`}) لأمر الشغل #أمر-${tripId}: يرجى طلب تحويل [${shortageItemsText}] من المقر الرئيسي مع السريالات المطلوبة.`
          });
        }
      }
    }

    res.status(201).json({ 
      success: true, 
      message: vehicleShortages.length > 0
        ? `تم إنشاء أمر الشغل (#${tripId}) وإرسال إشعار للمندوب بالبضاعة المطلوب تحويلها للعربية من المقر الرئيسي (${vehicleShortages.length} صنف)`
        : resolvedInitialStatus === 'preparing'
        ? `تم إرسال أمر الشغل (#${tripId}) لمرحلة التجهيز وإشعار المناديب المختارة بتجهيزه`
        : preparedInvoiceData
        ? `تم اعتماد أمر الشغل (#${tripId}) وربط مسودة الفاتورة (#${preparedInvoiceData.invoiceNumber}) — لن يتأثر رصيد المخزن حتى إتمام أمر الشغل`
        : 'تم تسليم العهدة واعتماد أمر الشغل وإشعار كافة المناديب بنجاح',
      tripId,
      status: resolvedInitialStatus,
      assigned_reps_count: repList.length,
      pending_invoice_deferred: Boolean(preparedInvoiceData),
      vehicle_shortages: vehicleShortages,
      invoice: null
    });
  } catch (err) {
    console.error('Dispatch error:', err);
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: 'خطأ في إنشاء الرحلة والعهدة' });
  }
});

// Helper: check if caller is primary rep or co-assigned rep in trip_reps
async function isUserAssignedToTrip(trip, userId) {
  if (!trip || !userId) return false;
  if (Number(trip.rep_id) === Number(userId)) return true;
  const coRep = await db.getAsync('SELECT 1 FROM trip_reps WHERE trip_id = ? AND rep_id = ?', [trip.id, userId]);
  return Boolean(coRep);
}

// POST /api/trips/:id/start (Rep confirms departure & starts the trip)
router.post('/:id/start', verifyToken, async (req, res) => {
  const tripId = req.params.id;

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'الرحلة غير موجودة' });
    }

    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك ببدء هذه الرحلة' });
    }

    if (trip.status === 'preparing' || trip.status === 'ready_to_confirm') {
      return res.status(400).json({
        success: false,
        message: 'لا يمكن بدء تنفيذ أمر الشغل قبل إتمام التجهيز وتأكيد المدير العام لأمر الشغل'
      });
    }

    if (trip.status !== 'pending_start') {
      return res.status(400).json({ success: false, message: 'الرحلة مبدوءة بالفعل أو تم الانتهاء منها' });
    }

    const { latitude, longitude, pause_active = false, pause_reason = 'تعليق مؤقت لفتح أمر شغل آخر' } = req.body || {};
    const actingRepId = assignedRep ? req.user.id : trip.rep_id;

    // Check if rep currently has another trip 'in_progress'
    const otherActive = await db.getAsync(`
      SELECT t.id FROM trips t
      LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
      WHERE (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress' AND t.id != ?
      LIMIT 1
    `, [actingRepId, actingRepId, actingRepId, tripId]);

    if (otherActive && !pause_active) {
      return res.status(409).json({
        success: false,
        has_active_trip: true,
        active_trip_id: otherActive.id,
        message: `لديك أمر شغل مفتوح حالياً (#${otherActive.id}). قم بتعليقه مؤقتاً أولاً أو أضف تأكيد التعليق التلقائي لفتح هذا الأمر.`
      });
    }

    // Resolve departure coordinates (نقطة الخروج من المقر)
    let startLat = (latitude != null && !isNaN(Number(latitude))) ? Number(latitude) : null;
    let startLng = (longitude != null && !isNaN(Number(longitude))) ? Number(longitude) : null;

    if (!startLat || !startLng) {
      const rep = await db.getAsync('SELECT current_lat, current_lng FROM users WHERE id = ?', [trip.rep_id]);
      if (rep && rep.current_lat && rep.current_lng) {
        startLat = Number(rep.current_lat);
        startLng = Number(rep.current_lng);
      }
    }

    if (!startLat || !startLng) {
      const storeLatRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'store_lat'`);
      const storeLngRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'store_lng'`);
      startLat = storeLatRow && storeLatRow.value ? parseFloat(storeLatRow.value) : 30.0520;
      startLng = storeLngRow && storeLngRow.value ? parseFloat(storeLngRow.value) : 31.3418;
    }

    const assignedRepIds = await db.runInTransaction(async (tx) => {
      if (otherActive && pause_active) {
        await tx.runAsync(
          `UPDATE trips SET status = 'paused', paused_at = CURRENT_TIMESTAMP, paused_reason = ? WHERE id = ? AND status = 'in_progress'`,
          [String(pause_reason || 'تعليق مؤقت لفتح أمر شغل آخر').trim(), otherActive.id]
        );
      }

      await tx.runAsync(
        `UPDATE trips SET status = 'in_progress', start_time = COALESCE(start_time, CURRENT_TIMESTAMP), paused_at = NULL WHERE id = ?`,
        [tripId]
      );

      // The rep is now heading to the customer.
      await advanceMaintenanceStatus(tx, trip, 'en_route');

      if (startLat && startLng) {
        await tx.runAsync(
          `INSERT INTO location_logs (trip_id, rep_id, latitude, longitude, speed, battery, recorded_at)
           VALUES (?, ?, ?, ?, 0, 100, CURRENT_TIMESTAMP)`,
          [tripId, trip.rep_id, startLat, startLng]
        );
        await tx.runAsync(
          `UPDATE users SET current_lat = ?, current_lng = ?, last_active = CURRENT_TIMESTAMP WHERE id = ?`,
          [startLat, startLng, trip.rep_id]
        );
      }

      const tReps = await tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      const allIds = [trip.rep_id, actingRepId, ...tReps.map(r => r.rep_id)];
      await syncRepIsOnTrip(tx, allIds);
      return allIds;
    });

    const io = req.app.get('io');
    if (io) {
      if (otherActive && pause_active) {
        io.to('role:admin').to('perm:active-trips').to('perm:work-plan').to(`user:${actingRepId}`).emit('trip-paused', {
          tripId: otherActive.id,
          rep_id: actingRepId,
          paused_reason: String(pause_reason || 'تعليق مؤقت لفتح أمر شغل آخر').trim(),
          paused_at: new Date().toISOString()
        });
      }
      let target = io.to('role:admin').to('perm:active-trips').to('perm:work-plan');
      for (const rid of [...new Set(assignedRepIds.filter(Boolean))]) {
        target = target.to(`user:${rid}`);
      }
      target.emit('trip-started', {
        tripId: Number(tripId),
        rep_id: trip.rep_id,
        start_time: new Date().toISOString(),
        startLat,
        startLng
      });
      io.to('tracking:viewers').emit('live-tracking-update', {
        rep_id: trip.rep_id,
        latitude: startLat,
        longitude: startLng,
        speed: 0,
        battery: 100,
        trip_id: Number(tripId),
        timestamp: new Date().toISOString(),
        savedToTrail: true
      });
    }

    res.json({ success: true, message: 'تم بدء أمر الشغل بنجاح وبدء التتبع المباشر' });
  } catch (err) {
    console.error('Start trip error:', err);
    res.status(500).json({ success: false, message: 'خطأ في بدء الرحلة' });
  }
});

// POST /api/trips/:id/pause (Rep or Admin pauses an open work order until completion)
router.post('/:id/pause', verifyToken, async (req, res) => {
  const tripId = req.params.id;
  const { reason = '' } = req.body || {};

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const hasOpsPerm = Array.isArray(req.user.permissions) && (req.user.permissions.includes('active-trips') || req.user.permissions.includes('work-plan'));
    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !hasOpsPerm && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتعليق أمر الشغل هذا' });
    }

    if (!['in_progress', 'returned'].includes(trip.status)) {
      return res.status(400).json({ success: false, message: 'يمكن تعليق أمر الشغل قيد التنفيذ فقط' });
    }

    const cleanReason = String(reason || '').trim() || 'تعليق مؤقت لحين استكمال التنفيذ';
    const assignedReps = await db.runInTransaction(async (tx) => {
      const upd = await tx.runAsync(
        `UPDATE trips SET status = 'paused', paused_at = CURRENT_TIMESTAMP, paused_reason = ? WHERE id = ? AND status IN ('in_progress', 'returned')`,
        [cleanReason, tripId]
      );
      if (!upd || upd.changes !== 1) {
        const err = new Error('تعذر تعليق أمر الشغل لتغير حالته');
        err.status = 409;
        throw err;
      }
      const reps = await tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      const repIdsToSync = [trip.rep_id, ...reps.map(r => r.rep_id)];
      await syncRepIsOnTrip(tx, repIdsToSync);
      return repIdsToSync;
    });

    const io = req.app.get('io');
    if (io) {
      let target = io.to('role:admin').to('perm:active-trips').to('perm:work-plan');
      for (const rid of [...new Set(assignedReps.filter(Boolean))]) {
        target = target.to(`user:${rid}`);
      }
      target.emit('trip-paused', {
        tripId: Number(tripId),
        rep_id: trip.rep_id,
        paused_reason: cleanReason,
        paused_at: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      message: 'تم تعليق أمر الشغل مؤقتاً بنجاح، يمكنك الآن فتح أي أمر شغل آخر أو استئنافه لاحقاً حتى الإتمام',
      status: 'paused',
      paused_reason: cleanReason
    });
  } catch (err) {
    console.error('Pause trip error:', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'خطأ في تعليق أمر الشغل' });
  }
});

// POST /api/trips/:id/resume (Rep or Admin resumes a paused work order)
router.post('/:id/resume', verifyToken, async (req, res) => {
  const tripId = req.params.id;
  const { pause_active = false, pause_reason = 'تعليق مؤقت لاستئناف أمر شغل آخر' } = req.body || {};

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const hasOpsPerm = Array.isArray(req.user.permissions) && (req.user.permissions.includes('active-trips') || req.user.permissions.includes('work-plan'));
    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !hasOpsPerm && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك باستئناف أمر الشغل هذا' });
    }

    if (trip.status !== 'paused') {
      return res.status(400).json({ success: false, message: 'أمر الشغل ليس في حالة تعليق مؤقت' });
    }

    const actingRepId = assignedRep ? req.user.id : trip.rep_id;
    const otherActive = await db.getAsync(`
      SELECT t.id FROM trips t
      LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
      WHERE (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress' AND t.id != ?
      LIMIT 1
    `, [actingRepId, actingRepId, actingRepId, tripId]);

    if (otherActive && !pause_active) {
      return res.status(409).json({
        success: false,
        has_active_trip: true,
        active_trip_id: otherActive.id,
        message: `لديك أمر شغل مفتوح حالياً (#${otherActive.id}). قم بتعليقه أولاً أو أكد التعليق التلقائي لاستئناف هذا الأمر.`
      });
    }

    const assignedReps = await db.runInTransaction(async (tx) => {
      if (otherActive && pause_active) {
        await tx.runAsync(
          `UPDATE trips SET status = 'paused', paused_at = CURRENT_TIMESTAMP, paused_reason = ? WHERE id = ? AND status = 'in_progress'`,
          [String(pause_reason || 'تعليق مؤقت لاستئناف أمر شغل آخر').trim(), otherActive.id]
        );
      }

      const upd = await tx.runAsync(
        `UPDATE trips SET status = 'in_progress', start_time = COALESCE(start_time, CURRENT_TIMESTAMP), paused_at = NULL WHERE id = ? AND status = 'paused'`,
        [tripId]
      );
      if (!upd || upd.changes !== 1) {
        const err = new Error('تعذر استئناف أمر الشغل لتغير حالته');
        err.status = 409;
        throw err;
      }
      const reps = await tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      const repIdsToSync = [trip.rep_id, actingRepId, ...reps.map(r => r.rep_id)];
      await syncRepIsOnTrip(tx, repIdsToSync);
      return repIdsToSync;
    });

    const io = req.app.get('io');
    if (io) {
      if (otherActive && pause_active) {
        io.to('role:admin').to('perm:active-trips').to('perm:work-plan').to(`user:${actingRepId}`).emit('trip-paused', {
          tripId: otherActive.id,
          rep_id: actingRepId,
          paused_reason: String(pause_reason || 'تعليق مؤقت لاستئناف أمر شغل آخر').trim(),
          paused_at: new Date().toISOString()
        });
      }
      let target = io.to('role:admin').to('perm:active-trips').to('perm:work-plan');
      for (const rid of [...new Set(assignedReps.filter(Boolean))]) {
        target = target.to(`user:${rid}`);
      }
      target.emit('trip-resumed', {
        tripId: Number(tripId),
        rep_id: trip.rep_id,
        resumed_at: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      message: 'تم استئناف العمل على أمر الشغل بنجاح',
      status: 'in_progress'
    });
  } catch (err) {
    console.error('Resume trip error:', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'خطأ في استئناف أمر الشغل' });
  }
});

// POST /api/trips/:id/mark-prepared (Rep or Admin signals work order preparation is complete -> notifies Admin for confirmation)
router.post('/:id/mark-prepared', verifyToken, async (req, res) => {
  const tripId = req.params.id;
  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const hasOpsPerm = Array.isArray(req.user.permissions) && ['work-plan', 'dispatch', 'side-warehouse'].some(p => req.user.permissions.includes(p));
    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !hasOpsPerm && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتجهيز هذا الأمر' });
    }

    if (!['preparing', 'ready_to_confirm'].includes(trip.status)) {
      return res.status(400).json({ success: false, message: 'أمر الشغل ليس في مرحلة التجهيز المبدئي' });
    }

    if (trip.stock_source === 'vehicle' && trip.vehicle_id && !trip.linked_invoice_id && trip.pending_invoice_payload) {
      const { shortages } = await computeVehicleStockShortages({
        vehicleId: Number(trip.vehicle_id),
        pendingInvoicePayload: trip.pending_invoice_payload,
        executor: db
      });
      if (shortages.length > 0) {
        const missingText = shortages.map(s => `${s.product_name} (ناقص ${s.shortage_qty})`).join('، ');
        return res.status(400).json({
          success: false,
          message: `لا يمكن إنهاء التجهيز لوجود نقص بالعربية في: ${missingText}. يرجى إرسال طلب التحويل من المقر وانتظار موافقة أمين المخازن أولاً.`,
          vehicle_shortages: shortages
        });
      }
    }

    await db.runAsync(
      `UPDATE trips SET status = 'ready_to_confirm', work_order_status = 'ready_to_confirm' WHERE id = ?`,
      [tripId]
    );

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:work-plan').to('perm:active-trips').to('perm:dispatch').emit('trip-preparation-ready', {
        tripId: Number(tripId),
        prepared_by: req.user.name,
        message: `تم تجهيز أمر الشغل #أمر-${tripId} — بانتظار تأكيد المدير للبدء والتنفيذ`
      });
    }

    res.json({
      success: true,
      status: 'ready_to_confirm',
      message: `تم إشعار المدير بأن أمر الشغل #أمر-${tripId} جاهز وبانتظار التأكيد`
    });
  } catch (err) {
    console.error('Error in mark-prepared:', err);
    res.status(500).json({ success: false, message: 'خطأ في تحديث حالة تجهيز أمر الشغل' });
  }
});

// POST /api/trips/:id/approve-execution (Manager confirms prepared order -> releases to Reps for execution!)
router.post('/:id/approve-execution', verifyToken, requireAdmin, async (req, res) => {
  const tripId = req.params.id;
  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    if (!['preparing', 'ready_to_confirm'].includes(trip.status)) {
      return res.status(400).json({ success: false, message: 'أمر الشغل تم تأكيده للبدء بالفعل أو ليس في مرحلة التجهيز' });
    }

    if (trip.stock_source === 'vehicle' && trip.vehicle_id && !trip.linked_invoice_id && trip.pending_invoice_payload) {
      const { shortages } = await computeVehicleStockShortages({
        vehicleId: Number(trip.vehicle_id),
        pendingInvoicePayload: trip.pending_invoice_payload,
        executor: db
      });
      if (shortages.length > 0) {
        const missingText = shortages.map(s => `${s.product_name} (ناقص ${s.shortage_qty})`).join('، ');
        return res.status(400).json({
          success: false,
          message: `تعذر تأكيد بدء التنفيذ لوجود نقص بالعربية في: ${missingText}. يجب إتمام طلب التحويل للعربية واعتماده من أمين المخازن أولاً.`,
          vehicle_shortages: shortages
        });
      }
    }

    const assignedRepIds = await db.runInTransaction(async (tx) => {
      const upd = await tx.runAsync(
        `UPDATE trips
         SET status = 'pending_start',
             work_order_status = 'confirmed_dispatch',
             dispatch_confirmed_at = CURRENT_TIMESTAMP,
             dispatch_confirmed_by = ?
         WHERE id = ? AND status IN ('preparing', 'ready_to_confirm')`,
        [req.user.id, tripId]
      );
      if (!upd || upd.changes !== 1) {
        const err = new Error('تعذر تأكيد أمر الشغل لتغير حالته');
        err.status = 409;
        throw err;
      }
      const repsRows = await tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      return [...new Set([trip.rep_id, ...repsRows.map(r => r.rep_id)].filter(Boolean))];
    });

    const io = req.app.get('io');
    if (io) {
      let target = io.to('role:admin').to('perm:work-plan').to('perm:active-trips').to('perm:dispatch');
      for (const rId of assignedRepIds) {
        target = target.to(`user:${rId}`);
      }
      target.emit('trip-execution-confirmed', {
        tripId: Number(tripId),
        confirmed_by: req.user.name,
        status: 'pending_start'
      });

      for (const rId of assignedRepIds) {
        io.to(`user:${rId}`).emit(`rep-notification-${rId}`, {
          type: 'work_order_execute',
          tripId: Number(tripId),
          category: trip.category,
          message: `تم تأكيد أمر الشغل #أمر-${tripId} من المدير — يوجد أمر شغل يجب تنفيذه والتوجه لمقر العميل الآن`
        });
      }
    }

    res.json({
      success: true,
      status: 'pending_start',
      message: `تم تأكيد أمر الشغل #أمر-${tripId} وإرسال إشعار التنفيذ للمناديب بنجاح`
    });
  } catch (err) {
    console.error('Error in approve-execution:', err);
    res.status(err.status || 500).json({ success: false, message: safeErrorMessage(err, 'فشل في تأكيد أمر الشغل') });
  }
});

// POST /api/trips/:id/arrive (Rep confirms arrival at customer site before editing or delivering invoice)
router.post('/:id/arrive', verifyToken, async (req, res) => {
  const tripId = req.params.id;
  const { customer_id, lat = null, lng = null } = req.body || {};

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتسجيل الوصول لهذا الأمر' });
    }

    if (trip.status !== 'in_progress') {
      return res.status(400).json({ success: false, message: 'يجب بدء أمر الشغل والتوجه للعميل أولاً قبل تسجيل الوصول' });
    }

    const tcRow = customer_id
      ? await db.getAsync(
          `SELECT tc.*, COALESCE(cl.latitude, c.latitude) as target_lat, COALESCE(cl.longitude, c.longitude) as target_lng
           FROM trip_customers tc
           JOIN customers c ON c.id = tc.customer_id
           LEFT JOIN customer_locations cl ON cl.id = tc.customer_location_id
           WHERE tc.trip_id = ? AND tc.customer_id = ?`,
          [tripId, Number(customer_id)]
        )
      : await db.getAsync(
          `SELECT tc.*, COALESCE(cl.latitude, c.latitude) as target_lat, COALESCE(cl.longitude, c.longitude) as target_lng
           FROM trip_customers tc
           JOIN customers c ON c.id = tc.customer_id
           LEFT JOIN customer_locations cl ON cl.id = tc.customer_location_id
           WHERE tc.trip_id = ? ORDER BY tc.id ASC LIMIT 1`,
          [tripId]
        );

    if (!tcRow) {
      return res.status(404).json({ success: false, message: 'العميل غير مسند ضمن هذا الأمر' });
    }

    const repLat = lat !== null && lat !== undefined && !isNaN(Number(lat)) ? Number(lat) : null;
    const repLng = lng !== null && lng !== undefined && !isNaN(Number(lng)) ? Number(lng) : null;
    const targetLat = tcRow.target_lat !== null && tcRow.target_lat !== undefined && Number(tcRow.target_lat) !== 0 ? Number(tcRow.target_lat) : null;
    const targetLng = tcRow.target_lng !== null && tcRow.target_lng !== undefined && Number(tcRow.target_lng) !== 0 ? Number(tcRow.target_lng) : null;

    if (targetLat !== null && targetLng !== null && repLat !== null && repLng !== null) {
      const distMeters = calcDistanceMeters(repLat, repLng, targetLat, targetLng);
      if (distMeters > 1000) {
        return res.status(400).json({
          success: false,
          too_far: true,
          distance_meters: Math.round(distMeters),
          message: `موقعك الحالي يبعد (${Math.round(distMeters)} متر) عن مقر العميل المسجل، يرجى الوصول لمقر العميل أولاً`
        });
      }
    }

    await db.runAsync(
      `UPDATE trip_customers
       SET arrived_at = COALESCE(arrived_at, CURRENT_TIMESTAMP),
           arrived_lat = COALESCE(?, arrived_lat),
           arrived_lng = COALESCE(?, arrived_lng)
       WHERE id = ?`,
      [repLat, repLng, tcRow.id]
    );

    // Reaching the site means the device is now being inspected there.
    await advanceMaintenanceStatus(db, trip, 'under_inspection');

    const updatedTc = await db.getAsync('SELECT * FROM trip_customers WHERE id = ?', [tcRow.id]);

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:active-trips').to('perm:work-plan').emit('trip-customer-arrived', {
        tripId: Number(tripId),
        customer_id: tcRow.customer_id,
        rep_id: req.user.id,
        arrived_at: updatedTc.arrived_at
      });
    }

    res.json({
      success: true,
      message: 'تم تأكيد الوصول إلى مقر العميل بنجاح، يمكنك الآن العمل على الفاتورة والتسليم',
      arrived_at: updatedTc.arrived_at
    });
  } catch (err) {
    console.error('Error recording customer arrival:', err);
    res.status(500).json({ success: false, message: 'فشل في تأكيد الوصول لمقر العميل' });
  }
});

// GET /api/trips/active (Admin or Ops deputy gets all active & preparing trips)
router.get('/active', verifyToken, requireAdminOrPermission('work-plan', 'active-trips', 'dispatch'), async (req, res) => {
  try {
    const trips = await db.allAsync(`
      SELECT t.*, u.name as rep_name, u.username as rep_username, u.phone as rep_phone,
             u.current_lat, u.current_lng, u.last_active,
             att.clock_out as rep_clock_out,
             CASE WHEN att.clock_out IS NOT NULL THEN 1 ELSE 0 END as rep_is_clocked_out,
             CASE WHEN el.id IS NOT NULL THEN 1 ELSE 0 END as rep_is_on_leave
      FROM trips t
      JOIN users u ON u.id = t.rep_id
      LEFT JOIN (
        SELECT ea.user_id, ea.employee_id, ea.clock_out
        FROM employee_attendance ea
        JOIN (
          SELECT MAX(id) as max_id
          FROM employee_attendance
          WHERE attendance_date = date('now', 'localtime')
          GROUP BY COALESCE(user_id, employee_id)
        ) latest ON ea.id = latest.max_id
      ) att ON (att.user_id = u.id OR (u.employee_id IS NOT NULL AND att.employee_id = u.employee_id))
      LEFT JOIN (
        SELECT el_in.id, el_in.user_id, el_in.employee_id
        FROM employee_leaves el_in
        JOIN (
          SELECT MAX(id) as max_id
          FROM employee_leaves
          WHERE status = 'approved' AND date('now', 'localtime') BETWEEN date(start_date) AND date(end_date)
          GROUP BY COALESCE(user_id, employee_id)
        ) latest_el ON el_in.id = latest_el.max_id
      ) el ON (el.user_id = u.id OR (u.employee_id IS NOT NULL AND el.employee_id = u.employee_id))
      WHERE t.status IN ('preparing', 'ready_to_confirm', 'pending_start', 'in_progress', 'paused', 'returned', 'prepared', 'confirmed')
      ORDER BY COALESCE(t.start_time, t.created_at) DESC
    `);

    // Fetch items, invoices, and assigned customers for each trip
    for (const trip of trips) {
      trip.items = await db.allAsync(`
        SELECT ti.*, p.name as product_name, p.code as product_code, p.unit_price, p.unit, p.has_serial
        FROM trip_items ti
        JOIN products p ON p.id = ti.product_id
        WHERE ti.trip_id = ?
      `, [trip.id]);

      for (const item of trip.items) {
        if (item.has_serial === 1) {
          item.serials_detail = await db.allAsync(
            `SELECT serial_number, status, sold_invoice_id FROM product_serials 
             WHERE used_trip_id = ? AND product_id = ?
             ORDER BY id ASC`,
            [trip.id, item.product_id]
          );
        } else {
          item.serials_detail = [];
        }
      }

      trip.vehicle_items = trip.vehicle_id ? await getVehicleCustodyItemsForTrip(trip) : [];
      trip.stock_requests = await db.allAsync(`
        SELECT sr.*, p.name as product_name, p.code as product_code, u1.name as requester_name
        FROM stock_requests sr
        JOIN products p ON p.id = sr.product_id
        LEFT JOIN users u1 ON u1.id = sr.requested_by_user_id
        WHERE sr.trip_id = ?
        ORDER BY sr.id DESC
      `, [trip.id]);

      trip.invoices = await db.allAsync(`
        SELECT inv.*, c.name as customer_name, c.business_name
        FROM invoices inv
        JOIN customers c ON c.id = inv.customer_id
        WHERE inv.trip_id = ?
        ORDER BY inv.created_at DESC
      `, [trip.id]);

      // Multi-Rep assignments
      trip.assigned_reps = await db.allAsync(`
        SELECT tr.*, u.name as rep_name, u.username as rep_username, u.phone as rep_phone, u.employment_type
        FROM trip_reps tr
        JOIN users u ON u.id = tr.rep_id
        WHERE tr.trip_id = ?
        ORDER BY tr.is_primary DESC, tr.id ASC
      `, [trip.id]);

      if (!trip.assigned_reps || trip.assigned_reps.length === 0) {
        trip.assigned_reps = [{
          id: 0,
          trip_id: trip.id,
          rep_id: trip.rep_id,
          rep_name: trip.rep_name,
          rep_username: trip.rep_username,
          rep_phone: trip.rep_phone,
          employment_type: 'salary',
          commission_type: 'fixed',
          commission_value: 0,
          commission_amount: 0,
          is_primary: 1,
          is_settled: (trip.status === 'confirmed' || trip.status === 'settled') ? 1 : 0
        }];
      }

      trip.assigned_customers = await db.allAsync(`
        SELECT tc.id as trip_customer_id, tc.status as delivery_status, tc.invoice_id,
               tc.arrived_at, tc.arrived_lat, tc.arrived_lng,
               tc.customer_location_id,
               COALESCE(tc.customer_location_name, cl.name, 'المقر الرئيسي') as customer_location_name,
               COALESCE(tc.customer_location_address, cl.address, c.address) as customer_location_address,
               c.id as customer_id, c.name as customer_name, c.business_name, c.phone,
               COALESCE(cl.address, tc.customer_location_address, c.address) as address,
               COALESCE(cl.latitude, c.latitude) as latitude,
               COALESCE(cl.longitude, c.longitude) as longitude,
               c.notes as customer_notes
        FROM trip_customers tc
        JOIN customers c ON c.id = tc.customer_id
        LEFT JOIN customer_locations cl ON cl.id = tc.customer_location_id
        WHERE tc.trip_id = ?
      `, [trip.id]);

      // Multi-Rep assignments
      trip.assigned_reps = await db.allAsync(`
        SELECT tr.*, u.name as rep_name, u.username as rep_username, u.phone as rep_phone, u.employment_type
        FROM trip_reps tr
        JOIN users u ON u.id = tr.rep_id
        WHERE tr.trip_id = ?
        ORDER BY tr.is_primary DESC, tr.id ASC
      `, [trip.id]);

      if (trip.serial_number && trip.serial_number.trim()) {
        const devCount = await db.getAsync(`
          SELECT COUNT(*) as count FROM trips 
          WHERE serial_number IS NOT NULL AND LOWER(TRIM(serial_number)) = LOWER(TRIM(?))
        `, [trip.serial_number]);
        trip.device_orders_count = devCount ? devCount.count : 1;
      } else {
        trip.device_orders_count = 0;
      }
    }

    res.json({ success: true, trips });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب الرحلات الجارية' });
  }
});

// GET /api/trips/my-active (Rep gets all open work orders + active/selected order details)
router.get('/my-active', verifyToken, async (req, res) => {
  const requestedTripId = req.query.trip_id ? Number(req.query.trip_id) : null;

  try {
    const openTrips = await db.allAsync(`
      SELECT t.*,
             (SELECT GROUP_CONCAT(COALESCE(NULLIF(c.business_name, ''), c.name), '، ')
              FROM trip_customers tc JOIN customers c ON c.id = tc.customer_id
              WHERE tc.trip_id = t.id) as customers_summary
      FROM trips t
      WHERE t.id IN (
        SELECT DISTINCT t2.id FROM trips t2
        LEFT JOIN trip_reps tr ON tr.trip_id = t2.id AND tr.rep_id = ?
        WHERE (t2.rep_id = ? OR tr.rep_id = ?)
          AND t2.status IN ('preparing', 'ready_to_confirm', 'pending_start', 'in_progress', 'paused', 'returned', 'prepared')
      )
      ORDER BY CASE t.status
        WHEN 'in_progress' THEN 1
        WHEN 'pending_start' THEN 2
        WHEN 'preparing' THEN 3
        WHEN 'ready_to_confirm' THEN 4
        WHEN 'paused' THEN 5
        WHEN 'returned' THEN 6
        WHEN 'prepared' THEN 7
        ELSE 8
      END ASC, t.id DESC
    `, [req.user.id, req.user.id, req.user.id]);

    if (!openTrips || openTrips.length === 0) {
      return res.json({ success: true, trip: null, my_trips: [], custody: [], assigned_customers: [], invoices: [] });
    }

    let trip = null;
    if (requestedTripId && Number.isFinite(requestedTripId)) {
      trip = openTrips.find(t => Number(t.id) === requestedTripId) || null;
    }
    if (!trip) {
      trip = openTrips[0];
    }

    const myTripsSummary = openTrips.map(t => ({
      id: t.id,
      status: t.status,
      category: t.category,
      order_type: t.order_type,
      service_fee: t.service_fee,
      vehicle_id: t.vehicle_id || null,
      vehicle_name: t.vehicle_name || '',
      paused_at: t.paused_at,
      paused_reason: t.paused_reason,
      customers_summary: t.customers_summary || '',
      linked_invoice_number: t.linked_invoice_number || '',
      created_at: t.created_at,
      start_time: t.start_time
    }));

    // Get assigned custody items with remaining calculations & active custody serials
    const items = await db.allAsync(`
      SELECT ti.id, ti.trip_id, ti.product_id, ti.quantity_given, ti.quantity_sold,
             (ti.quantity_given - ti.quantity_sold) as quantity_remaining,
             ti.serial_numbers, ti.from_invoice,
             p.name as product_name, p.code as product_code, p.unit_price, p.wholesale_price, p.unit, p.has_serial
      FROM trip_items ti
      JOIN products p ON p.id = ti.product_id
      WHERE ti.trip_id = ?
    `, [trip.id]);

    for (const item of items) {
      item.source = 'trip';
      if (item.has_serial === 1) {
        const activeSerials = await db.allAsync(
          `SELECT serial_number FROM product_serials 
           WHERE used_trip_id = ? AND product_id = ? AND status = 'with_rep'
           ORDER BY id ASC`,
          [trip.id, item.product_id]
        );
        item.available_serials = activeSerials.map(s => s.serial_number);
        item.all_assigned_serials = item.serial_numbers ? JSON.parse(item.serial_numbers) : [];
      } else {
        item.available_serials = [];
        item.all_assigned_serials = [];
      }
    }

    // Include live vehicle contents as the rep's custody when a vehicle is assigned to this work order
    if (trip.vehicle_id) {
      const vehCustody = await getVehicleCustodyItemsForTrip(trip);
      const manualProductIds = new Set(
        items.filter(i => !i.from_invoice).map(i => Number(i.product_id))
      );
      for (const vc of vehCustody) {
        if (!manualProductIds.has(Number(vc.product_id))) {
          items.push(vc);
        }
      }
    }

    // Assigned reps for this work order
    const assignedReps = await db.allAsync(`
      SELECT tr.*, u.name as rep_name, u.phone as rep_phone, u.employment_type
      FROM trip_reps tr
      JOIN users u ON u.id = tr.rep_id
      WHERE tr.trip_id = ?
      ORDER BY tr.is_primary DESC, tr.id ASC
    `, [trip.id]);

    trip.assigned_reps = assignedReps;
    trip.my_commission = assignedReps.find(r => r.rep_id === req.user.id) || null;

    // Get assigned customers/orders for this trip (Locations sent by Admin)
    const assignedCustomers = await db.allAsync(`
      SELECT tc.id as trip_customer_id, tc.status as delivery_status, tc.invoice_id,
             tc.arrived_at, tc.arrived_lat, tc.arrived_lng,
             tc.customer_location_id,
             COALESCE(tc.customer_location_name, cl.name, 'المقر الرئيسي') as customer_location_name,
             COALESCE(tc.customer_location_address, cl.address, c.address) as customer_location_address,
             c.id as customer_id, c.name as customer_name, c.business_name, c.phone,
             COALESCE(cl.address, tc.customer_location_address, c.address) as address,
             COALESCE(cl.latitude, c.latitude) as latitude,
             COALESCE(cl.longitude, c.longitude) as longitude,
             c.notes as customer_notes
      FROM trip_customers tc
      JOIN customers c ON c.id = tc.customer_id
      LEFT JOIN customer_locations cl ON cl.id = tc.customer_location_id
      WHERE tc.trip_id = ?
    `, [trip.id]);

    // Area-based coordinates resolver for Egypt
    const resolveAreaCoords = (addr) => {
      const text = (addr || '').toLowerCase();
      if (text.includes('معادي') || text.includes('maadi')) return { lat: 29.9602, lng: 31.2569 };
      if (text.includes('مدينة نصر') || text.includes('نصر') || text.includes('nasr')) return { lat: 30.0520, lng: 31.3418 };
      if (text.includes('تجمع') || text.includes('tagamoa')) return { lat: 29.9948, lng: 31.4229 };
      if (text.includes('مصر الجديدة') || text.includes('روكسي') || text.includes('heliopolis')) return { lat: 30.0900, lng: 31.3250 };
      if (text.includes('وسط البلد') || text.includes('تحرير') || text.includes('downtown')) return { lat: 30.0444, lng: 31.2357 };
      if (text.includes('دقي') || text.includes('dokki')) return { lat: 30.0380, lng: 31.2100 };
      if (text.includes('مهندسين') || text.includes('mohandessin')) return { lat: 30.0550, lng: 31.2000 };
      if (text.includes('هرم') || text.includes('فيصل') || text.includes('haram')) return { lat: 29.9980, lng: 31.1850 };
      if (text.includes('اكتوبر') || text.includes('أكتوبر') || text.includes('زايد')) return { lat: 29.9723, lng: 30.9409 };
      if (text.includes('شبرا')) return { lat: 30.0800, lng: 31.2450 };
      if (text.includes('حلوان')) return { lat: 29.8400, lng: 31.3300 };
      if (text.includes('اسكندرية') || text.includes('إسكندرية')) return { lat: 31.2000, lng: 29.9000 };
      return { lat: 30.0444, lng: 31.2357 };
    };

    const resolvedAssignedCustomers = (assignedCustomers || []).map(s => {
      let lat = s.latitude ? Number(s.latitude) : null;
      let lng = s.longitude ? Number(s.longitude) : null;

      if (!lat || !lng || isNaN(lat) || isNaN(lng)) {
        const resolved = resolveAreaCoords(s.address || s.business_name || s.customer_name);
        lat = resolved.lat;
        lng = resolved.lng;
      }

      return {
        ...s,
        latitude: lat,
        longitude: lng
      };
    });

    // Get today's invoices
    const invoices = await db.allAsync(`
      SELECT inv.*, c.name as customer_name, c.business_name
      FROM invoices inv
      JOIN customers c ON c.id = inv.customer_id
      WHERE inv.trip_id = ?
      ORDER BY inv.created_at DESC
    `, [trip.id]);

    // Stock requests linked to this trip (for Rep & Admin visibility during preparation)
    const rawTripStockRequests = await db.allAsync(`
      SELECT sr.*, p.name as product_name, p.code as product_code, p.unit, p.has_serial, sw2.name as to_side_vehicle_name
      FROM stock_requests sr
      JOIN products p ON p.id = sr.product_id
      LEFT JOIN side_warehouses sw2 ON sw2.id = sr.to_side_warehouse_id
      WHERE sr.trip_id = ?
      ORDER BY sr.id DESC
    `, [trip.id]);

    const tripStockRequests = (rawTripStockRequests || []).map(sr => {
      let parsedSerials = [];
      if (sr.serial_numbers) {
        try {
          parsedSerials = typeof sr.serial_numbers === 'string' ? JSON.parse(sr.serial_numbers) : sr.serial_numbers;
        } catch (_) {
          parsedSerials = [];
        }
      }
      return {
        ...sr,
        serial_numbers: Array.isArray(parsedSerials) ? parsedSerials : []
      };
    });

    const vehicleShortages = (trip.stock_source === 'vehicle' && trip.vehicle_id && !trip.linked_invoice_id && trip.pending_invoice_payload)
      ? (await computeVehicleStockShortages({
          vehicleId: Number(trip.vehicle_id),
          pendingInvoicePayload: trip.pending_invoice_payload,
          executor: db
        })).shortages
      : [];

    res.json({
      success: true,
      trip,
      my_trips: myTripsSummary,
      custody: items,
      stock_requests: tripStockRequests,
      vehicle_shortages: vehicleShortages,
      assigned_customers: resolvedAssignedCustomers,
      invoices
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات العهدة' });
  }
});

// POST /api/trips/:id/return (Rep signals returning to headquarters)
router.post('/:id/return', verifyToken, async (req, res) => {
  const tripId = req.params.id;

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'الرحلة غير موجودة' });
    }

    const hasOpsPerm = Array.isArray(req.user.permissions) && (req.user.permissions.includes('active-trips') || req.user.permissions.includes('work-plan'));
    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !hasOpsPerm && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتسجيل عودة هذه الرحلة' });
    }

    if (trip.status === 'settled' || trip.status === 'confirmed') {
      return res.status(400).json({ success: false, message: 'لا يمكن إعادة رحلة مسوّاة أو مؤكدة إلى حالة العودة' });
    }

    await db.runAsync(`UPDATE trips SET status = 'returned' WHERE id = ?`, [tripId]);

    // The rep has finished the visit and is back; the work itself is complete.
    await advanceMaintenanceStatus(db, trip, 'repaired');
    const rReps = await db.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
    await syncRepIsOnTrip(db, [trip.rep_id, ...rReps.map(r => r.rep_id)]);

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:active-trips').to('perm:work-plan').to('perm:settlement').to(`user:${trip.rep_id}`).emit('rep-returned-to-base', { tripId, rep_id: trip.rep_id });
    }

    res.json({ success: true, message: 'تم تسجيل العودة للمقر بنجاح، يرجى التوجه لتسوية العهدة' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تسجيل العودة' });
  }
});

// POST /api/trips/:id/settle (Admin performs custody settlement whenever desired, including vehicle custody)
router.post('/:id/settle', verifyToken, requireAdmin, async (req, res) => {
  const tripId = req.params.id;
  const { returns, vehicle_returns, cash_collected, notes } = req.body;

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'الرحلة غير موجودة' });
    }

    if (trip.status === 'settled') {
      return res.status(400).json({ success: false, message: 'تمت تسوية هذا الأمر بالفعل' });
    }

    const cashCollectedNum = Number(cash_collected || 0);
    if (!Number.isFinite(cashCollectedNum) || cashCollectedNum < 0) {
      return res.status(400).json({ success: false, message: 'المبلغ المحصل غير صالح' });
    }

    const returnList = Array.isArray(returns) ? returns : [];

    // Strict custody reconciliation: every product that still has quantity in the rep's
    // custody must be explicitly decided (returned, or left as a shortage) before the trip
    // can be closed. Its quantity was already deducted at dispatch, so an item omitted from
    // the payload would otherwise silently disappear from the warehouse.
    const custodyItems = await db.allAsync(
      `SELECT ti.product_id, ti.quantity_given, ti.quantity_sold, p.name AS product_name
       FROM trip_items ti
       LEFT JOIN products p ON p.id = ti.product_id
       WHERE ti.trip_id = ? AND COALESCE(ti.from_invoice, 0) = 0`,
      [tripId]
    );
    const decidedProductIds = new Set(returnList.map((r) => Number(r.product_id)));
    const undecidedItems = (custodyItems || []).filter((ci) => {
      const remaining = Math.max(0, Number(ci.quantity_given || 0) - Number(ci.quantity_sold || 0));
      return remaining > 0 && !decidedProductIds.has(Number(ci.product_id));
    });
    if (undecidedItems.length > 0) {
      return res.status(400).json({
        success: false,
        incomplete_settlement: true,
        undecided_items: undecidedItems.map((ci) => ({
          product_id: ci.product_id,
          product_name: ci.product_name || `#${ci.product_id}`,
          remaining_in_custody: Math.max(0, Number(ci.quantity_given || 0) - Number(ci.quantity_sold || 0))
        })),
        message: `لا يمكن إغلاق التسوية: ${undecidedItems.length} صنفاً في العهدة لم يُحدَّد مصيره بعد (مرتجع أم عجز).`
      });
    }

    for (const ret of returnList) {
      const rQty = Number(ret.quantity_returned || 0);
      if (!Number.isInteger(rQty) || rQty < 0) {
        return res.status(400).json({ success: false, message: 'الكمية المرتجعة يجب أن تكون عدداً صحيحاً غير سالب' });
      }
      const item = await db.getAsync(
        'SELECT quantity_given, quantity_sold, from_invoice FROM trip_items WHERE trip_id = ? AND product_id = ?',
        [tripId, ret.product_id]
      );
      if (item && !item.from_invoice) {
        const expectedRemaining = Math.max(0, Number(item.quantity_given || 0) - Number(item.quantity_sold || 0));
        if (rQty > expectedRemaining) {
          return res.status(400).json({
            success: false,
            message: `الكمية المرتجعة (${rQty}) للصنف رقم ${ret.product_id} تتجاوز المتبقي بالعهدة (${expectedRemaining})`
          });
        }
      }
    }

    const vehReturnList = Array.isArray(vehicle_returns) ? vehicle_returns : [];
    for (const vRet of vehReturnList) {
      const rQty = Number(vRet.quantity_returned || 0);
      if (!Number.isInteger(rQty) || rQty < 0) {
        return res.status(400).json({ success: false, message: 'كمية مرتجع العربية يجب أن تكون عدداً صحيحاً غير سالب' });
      }
      if (rQty > 0) {
        if (!trip.vehicle_id) {
          return res.status(400).json({ success: false, message: 'أمر الشغل غير مرتبط بعربية لتسوية عهدتها' });
        }
        const availInVeh = await getVehicleProductQty(trip.vehicle_id, vRet.product_id);
        if (rQty > availInVeh) {
          return res.status(400).json({
            success: false,
            message: `الكمية المرتجعة من العربية (${rQty}) للصنف رقم ${vRet.product_id} تتجاوز المتاح حالياً بالعربية (${availInVeh})`
          });
        }
      }
    }

    const pendingSettlePrepared = await preparePendingTripInvoice(trip, req.user);
    let committedPendingSettleInv = null;

    await db.runInTransaction(async (tx) => {
      if (pendingSettlePrepared) {
        committedPendingSettleInv = await commitPendingTripInvoiceInTx({
          tx,
          tripId: trip.id,
          prepared: pendingSettlePrepared
        });
      }

      // Claim settlement atomically
      const claim = await tx.runAsync(
        `UPDATE trips 
         SET status = 'settled', end_time = CURRENT_TIMESTAMP, cash_collected = ?, notes = ?
         WHERE id = ? AND status != 'settled'`,
        [cashCollectedNum, notes || trip.notes || '', tripId]
      );
      if (!claim || claim.changes !== 1) {
        const err = new Error('تمت تسوية هذا الأمر بالفعل');
        err.status = 409;
        throw err;
      }

      // Closing the order is the final stage for a maintenance work order.
      await advanceMaintenanceStatus(tx, trip, 'delivered');

      // Process each manual custody return item inside transaction
      for (const ret of returnList) {
        const pId = ret.product_id;
        const returnedQty = Number(ret.quantity_returned || 0);

        const item = await tx.getAsync(
          'SELECT quantity_given, quantity_sold, from_invoice FROM trip_items WHERE trip_id = ? AND product_id = ?',
          [tripId, pId]
        );

        if (item && !item.from_invoice) {
          const expectedRemaining = Number(item.quantity_given || 0) - Number(item.quantity_sold || 0);
          const diff = returnedQty - expectedRemaining;

          await tx.runAsync(
            `UPDATE trip_items 
             SET quantity_returned = ?, difference = ?
             WHERE trip_id = ? AND product_id = ?`,
            [returnedQty, diff, tripId, pId]
          );

          if (returnedQty > 0) {
            if (trip.stock_source === 'vehicle' && trip.vehicle_id) {
              await adjustVehicleProductStock(trip.vehicle_id, pId, returnedQty, tx);
            } else {
              await tx.runAsync(
                `UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?`,
                [returnedQty, pId]
              );
            }
          }
        }
      }

      // Every custody row must end the settlement with an explicit decision, including the
      // ones whose remaining quantity is zero, so nothing is left as NULL in reporting.
      await tx.runAsync(
        `UPDATE trip_items
         SET quantity_returned = COALESCE(quantity_returned, 0),
             difference = COALESCE(difference, 0)
         WHERE trip_id = ? AND COALESCE(from_invoice, 0) = 0
           AND (quantity_returned IS NULL OR difference IS NULL)`,
        [tripId]
      );

      // Process vehicle custody settlement returns (Vehicle -> Main Warehouse)
      if (trip.vehicle_id && vehReturnList.length > 0) {
        for (const vRet of vehReturnList) {
          const pId = Number(vRet.product_id);
          const returnedQty = Number(vRet.quantity_returned || 0);
          if (returnedQty <= 0) continue;

          await adjustVehicleProductStock(trip.vehicle_id, pId, -returnedQty, tx);
          await tx.runAsync('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?', [returnedQty, pId]);

          // Move matching in-stock vehicle serials back to Main Warehouse
          const vehSerials = await tx.allAsync(
            `SELECT id FROM product_serials
             WHERE product_id = ? AND status = 'in_stock' AND warehouse = 'side' AND (side_warehouse_id = ? OR side_warehouse_id IS NULL)
             ORDER BY id ASC LIMIT ?`,
            [pId, trip.vehicle_id, returnedQty]
          );
          for (const vs of vehSerials) {
            await tx.runAsync(
              `UPDATE product_serials SET warehouse = 'main', side_warehouse_id = NULL WHERE id = ?`,
              [vs.id]
            );
          }

          const trfNum = `TRF-SET-${tripId}-${pId}-${Date.now().toString().slice(-4)}`;
          await tx.runAsync(
            `INSERT INTO inventory_transfers
             (transfer_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, quantity, transfer_type, notes, user_id)
             VALUES (?, ?, 'side', 'main', ?, ?, 'trip_settlement', ?, ?)`,
            [trfNum, pId, trip.vehicle_id, returnedQty, `تسوية عهدة العربية لأمر شغل #${tripId}`, req.user.id]
          );
        }
      }

      // Return any remaining unsold serials from this trip back to warehouse in_stock
      await tx.runAsync(
        `UPDATE product_serials 
         SET status = 'in_stock', used_trip_id = NULL, notes = COALESCE(notes || ' ', '') || ?
         WHERE used_trip_id = ? AND status = 'with_rep'`,
        [`تم إرجاعه للمخزن بتسوية أمر شغل #${tripId}`, tripId]
      );

      // Sync is_on_trip for primary & assigned reps based on remaining in_progress trips
      const repsForTrip = await tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      await syncRepIsOnTrip(tx, [trip.rep_id, ...repsForTrip.map(r => r.rep_id)]);
    });

    const io = req.app.get('io');
    if (committedPendingSettleInv && pendingSettlePrepared) {
      await finalizeDirectInvoicePostCommit({
        invoiceId: committedPendingSettleInv.invoiceId,
        prepared: pendingSettlePrepared,
        completeInvoice: committedPendingSettleInv.completeInvoice,
        io
      });
    }

    if (io) {
      io.to('role:admin').to('perm:settlement').to('perm:active-trips').to('perm:work-plan').to(`user:${trip.rep_id}`).emit('trip-settled', { tripId, rep_id: trip.rep_id });
    }

    res.json({ success: true, message: 'تم إتمام تسوية العهدة بنجاح وإرجاع البضاعة للمخزن' });
  } catch (err) {
    console.error('Settlement error:', err);
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: 'خطأ في تسوية العهدة' });
  }
});

// GET /api/trips/history (Admin views past settled trips)
router.get('/history', verifyToken, requireAdmin, async (req, res) => {
  try {
    const trips = await db.allAsync(`
      SELECT t.*, u.name as rep_name, u.username as rep_username, u.phone as rep_phone
      FROM trips t
      JOIN users u ON u.id = t.rep_id
      WHERE t.status = 'settled'
      ORDER BY t.end_time DESC
      LIMIT 100
    `);

    for (const trip of trips) {
      trip.items = await db.allAsync(`
        SELECT ti.*, p.name as product_name, p.code as product_code, p.unit_price, p.unit
        FROM trip_items ti
        JOIN products p ON p.id = ti.product_id
        WHERE ti.trip_id = ?
      `, [trip.id]);

      trip.invoices = await db.allAsync(`
        SELECT inv.*, c.name as customer_name, c.business_name
        FROM invoices inv
        JOIN customers c ON c.id = inv.customer_id
        WHERE inv.trip_id = ?
        ORDER BY inv.created_at DESC
      `, [trip.id]);

      trip.assigned_customers = await db.allAsync(`
        SELECT tc.id as trip_customer_id, tc.status as delivery_status, tc.invoice_id,
               tc.arrived_at, tc.arrived_lat, tc.arrived_lng,
               tc.customer_location_id,
               COALESCE(tc.customer_location_name, cl.name, 'المقر الرئيسي') as customer_location_name,
               COALESCE(tc.customer_location_address, cl.address, c.address) as customer_location_address,
               c.id as customer_id, c.name as customer_name, c.business_name, c.phone,
               COALESCE(cl.address, tc.customer_location_address, c.address) as address,
               COALESCE(cl.latitude, c.latitude) as latitude,
               COALESCE(cl.longitude, c.longitude) as longitude,
               c.notes as customer_notes
        FROM trip_customers tc
        JOIN customers c ON c.id = tc.customer_id
        LEFT JOIN customer_locations cl ON cl.id = tc.customer_location_id
        WHERE tc.trip_id = ?
      `, [trip.id]);

      // Multi-Rep assignments
      trip.assigned_reps = await db.allAsync(`
        SELECT tr.*, u.name as rep_name, u.username as rep_username, u.phone as rep_phone, u.employment_type
        FROM trip_reps tr
        JOIN users u ON u.id = tr.rep_id
        WHERE tr.trip_id = ?
        ORDER BY tr.is_primary DESC, tr.id ASC
      `, [trip.id]);

      if (trip.serial_number && trip.serial_number.trim()) {
        const devCount = await db.getAsync(`
          SELECT COUNT(*) as count FROM trips 
          WHERE serial_number IS NOT NULL AND LOWER(TRIM(serial_number)) = LOWER(TRIM(?))
        `, [trip.serial_number]);
        trip.device_orders_count = devCount ? devCount.count : 1;
      } else {
        trip.device_orders_count = 0;
      }
    }

    res.json({ success: true, trips });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل الرحلات' });
  }
});


// GET /api/trips/:id (Admin views complete details of a single trip / work plan)
router.get('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const trip = await db.getAsync(`
      SELECT t.*, u.name as rep_name, u.username as rep_username, u.phone as rep_phone,
             u.current_lat, u.current_lng, u.last_active
      FROM trips t
      JOIN users u ON u.id = t.rep_id
      WHERE t.id = ?
    `, [req.params.id]);

    if (!trip) {
      return res.status(404).json({ success: false, message: 'الرحلة / خطة العمل غير موجودة' });
    }

    trip.items = await db.allAsync(`
      SELECT ti.*, p.name as product_name, p.code as product_code, p.unit_price, p.unit
      FROM trip_items ti
      JOIN products p ON p.id = ti.product_id
      WHERE ti.trip_id = ?
    `, [trip.id]);

    trip.vehicle_items = trip.vehicle_id ? await getVehicleCustodyItemsForTrip(trip) : [];

    trip.invoices = await db.allAsync(`
      SELECT inv.*, c.name as customer_name, c.business_name, c.phone as customer_phone
      FROM invoices inv
      JOIN customers c ON c.id = inv.customer_id
      WHERE inv.trip_id = ?
      ORDER BY inv.created_at DESC
    `, [trip.id]);

    for (const inv of trip.invoices) {
      inv.items = await db.allAsync(`
        SELECT ii.*, p.name as product_name, p.unit
        FROM invoice_items ii
        JOIN products p ON p.id = ii.product_id
        WHERE ii.invoice_id = ?
      `, [inv.id]);
    }

    trip.assigned_customers = await db.allAsync(`
      SELECT tc.id as trip_customer_id, tc.status as delivery_status, tc.invoice_id,
             tc.customer_location_id,
             COALESCE(tc.customer_location_name, cl.name, 'المقر الرئيسي') as customer_location_name,
             COALESCE(tc.customer_location_address, cl.address, c.address) as customer_location_address,
             c.id as customer_id, c.name as customer_name, c.business_name, c.phone,
             COALESCE(cl.address, tc.customer_location_address, c.address) as address,
             COALESCE(cl.latitude, c.latitude) as latitude,
             COALESCE(cl.longitude, c.longitude) as longitude,
             c.notes as customer_notes
      FROM trip_customers tc
      JOIN customers c ON c.id = tc.customer_id
      LEFT JOIN customer_locations cl ON cl.id = tc.customer_location_id
      WHERE tc.trip_id = ?
    `, [trip.id]);

    // Assigned reps
    trip.assigned_reps = await db.allAsync(`
      SELECT tr.*, u.name as rep_name, u.username as rep_username, u.phone as rep_phone, u.employment_type
      FROM trip_reps tr
      JOIN users u ON u.id = tr.rep_id
      WHERE tr.trip_id = ?
      ORDER BY tr.is_primary DESC, tr.id ASC
    `, [trip.id]);

    if (!trip.assigned_reps || trip.assigned_reps.length === 0) {
      trip.assigned_reps = [{
        id: 0,
        trip_id: trip.id,
        rep_id: trip.rep_id,
        rep_name: trip.rep_name,
        rep_username: trip.rep_username,
        rep_phone: trip.rep_phone,
        employment_type: 'salary',
        commission_type: 'fixed',
        commission_value: 0,
        commission_amount: 0,
        is_primary: 1,
        is_settled: (trip.status === 'confirmed' || trip.status === 'settled') ? 1 : 0
      }];
    }

    res.json({ success: true, trip });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في جلب تفاصيل خطة العمل' });
  }
});


// GET /api/trips/device-history/:serial (Public QR redacted summary; full details for authenticated staff)
router.get('/device-history/:serial', async (req, res) => {
  const serial = req.params.serial ? String(req.params.serial).trim() : '';
  if (!serial) {
    return res.status(400).json({ success: false, message: 'يرجى تقديم الرقم التسلسلي (السيريال) للجهاز' });
  }

  let authUser = null;
  try {
    const hdr = req.headers['authorization'];
    if (hdr) {
      const tok = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : hdr.trim();
      const decoded = jwt.verify(tok, JWT_SECRET);
      authUser = await hydrateUserFromDb(decoded);
    }
  } catch (e) {}

  // Full service history (technician notes, collected cash, customer PII) is staff-only.
  // Any signed-in user used to receive it because only the presence of a token was checked.
  const viewerPermissions = Array.isArray(authUser?.permissions) ? authUser.permissions : [];
  const canViewSensitive = Boolean(authUser) && (
    authUser.role === 'admin' ||
    ['returns', 'sales', 'all-invoices', 'reports', 'work-plan', 'active-trips', 'customers', 'mapbox-tracking', 'dispatch']
      .some((perm) => viewerPermissions.includes(perm))
  );

  try {
    const trips = await db.allAsync(`
      SELECT t.id, t.rep_id, t.status, t.order_type, t.device_model, t.serial_number,
             t.maintenance_status, t.maintenance_notes, t.service_fee, t.created_at,
             ${canViewSensitive ? 't.technician_notes, t.notes, t.total_sales_amount, t.cash_collected, t.assigned_reps_json, u.phone as rep_phone,' : ''}
             u.name as rep_name
      FROM trips t
      JOIN users u ON u.id = t.rep_id
      WHERE t.serial_number IS NOT NULL 
        AND TRIM(t.serial_number) != ''
        AND LOWER(TRIM(t.serial_number)) = LOWER(?)
      ORDER BY t.created_at DESC
    `, [serial]);

    // Attach items and customers to each historical trip
    for (const trip of trips) {
      trip.items = await db.allAsync(`
        SELECT ti.id, ti.product_id, ti.quantity_given, ti.quantity_sold,
               p.name as product_name, p.code as product_code, p.unit
               ${canViewSensitive ? ', p.unit_price' : ''}
        FROM trip_items ti
        JOIN products p ON p.id = ti.product_id
        WHERE ti.trip_id = ?
      `, [trip.id]);

      trip.assigned_customers = await db.allAsync(`
        SELECT tc.id as trip_customer_id, tc.status as delivery_status,
               c.business_name
               ${canViewSensitive ? ', c.id as customer_id, c.name as customer_name, c.phone, c.address, c.latitude, c.longitude, c.notes as customer_notes' : ''}
        FROM trip_customers tc
        JOIN customers c ON c.id = tc.customer_id
        WHERE tc.trip_id = ?
      `, [trip.id]);
    }

    const latestModel = trips.find(t => t.device_model)?.device_model || '';
    const rawCust = trips.find(t => t.assigned_customers && t.assigned_customers[0])?.assigned_customers[0] || null;
    const latestCustomer = rawCust
      ? (canViewSensitive ? rawCust : { business_name: rawCust.business_name || 'عميل مسجل' })
      : null;

    res.json({
      success: true,
      serial_number: serial,
      total_orders_count: trips.length,
      device_model: latestModel,
      customer: latestCustomer,
      history: trips
    });
  } catch (err) {
    console.error('Error fetching device history:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل صيانة الجهاز' });
  }
});

// PUT /api/trips/:id (Admin edits an existing work order)
router.put('/:id', verifyToken, requireAdmin, async (req, res) => {
  const tripId = req.params.id;
  const {
    rep_id,
    assigned_reps,
    category,
    customer_ids,
    order_type,
    device_model,
    serial_number,
    maintenance_status,
    maintenance_notes,
    service_fee,
    notes,
    status,
    items,
    vehicle_id
  } = req.body;

  try {
    const existingTrip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!existingTrip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    let updatedVehicleId = existingTrip.vehicle_id || null;
    let updatedVehicleName = existingTrip.vehicle_name || '';
    if (vehicle_id !== undefined) {
      if (vehicle_id) {
        const veh = await db.getAsync('SELECT id, name, plate_number FROM side_warehouses WHERE id = ?', [Number(vehicle_id)]);
        if (veh) {
          updatedVehicleId = veh.id;
          updatedVehicleName = `${veh.name}${veh.plate_number ? ` (${veh.plate_number})` : ''}`;
        }
      } else {
        updatedVehicleId = null;
        updatedVehicleName = '';
      }
    }

    const validCategory = category && ['maintenance', 'installation', 'setup', 'inspection'].includes(category)
      ? category
      : (existingTrip.category || 'maintenance');

    // Calculate effective total amount
    const newServiceFee = service_fee !== undefined ? Number(service_fee) : Number(existingTrip.service_fee || 0);
    if (!Number.isFinite(newServiceFee) || newServiceFee < 0) {
      return res.status(400).json({ success: false, message: 'سعر الخدمة غير صالح' });
    }
    const invTotalRow = await db.getAsync('SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE trip_id = ?', [tripId]);
    const effectiveTotal = (invTotalRow && Number(invTotalRow.total) > 0) ? Number(invTotalRow.total) : newServiceFee;

    // Handle primary rep ID
    let primaryRepId = rep_id !== undefined ? Number(rep_id) : existingTrip.rep_id;
    if (assigned_reps && Array.isArray(assigned_reps) && assigned_reps.length > 0) {
      primaryRepId = Number(assigned_reps.find(r => r.is_primary)?.rep_id || assigned_reps[0].rep_id);
    }

    const updatedRepsList = await db.runInTransaction(async (tx) => {
      await tx.runAsync(`
        UPDATE trips SET
          rep_id = COALESCE(?, rep_id),
          category = ?,
          order_type = COALESCE(?, order_type),
          device_model = COALESCE(?, device_model),
          serial_number = COALESCE(?, serial_number),
          maintenance_status = COALESCE(?, maintenance_status),
          maintenance_notes = COALESCE(?, maintenance_notes),
          service_fee = ?,
          total_amount = ?,
          notes = COALESCE(?, notes),
          status = COALESCE(?, status),
          assigned_reps_json = COALESCE(?, assigned_reps_json),
          vehicle_id = ?,
          vehicle_name = ?
        WHERE id = ?
      `, [
        primaryRepId,
        validCategory,
        order_type !== undefined ? order_type : null,
        device_model !== undefined ? String(device_model).trim() : null,
        serial_number !== undefined ? String(serial_number).trim() : null,
        maintenance_status !== undefined ? maintenance_status : null,
        maintenance_notes !== undefined ? maintenance_notes : null,
        newServiceFee,
        effectiveTotal,
        notes !== undefined ? notes : null,
        status !== undefined ? status : null,
        assigned_reps ? JSON.stringify(assigned_reps) : null,
        updatedVehicleId,
        updatedVehicleName,
        tripId
      ]);

      // If assigned_reps provided, sync trip_reps
      const repIdsToSync = [existingTrip.rep_id, primaryRepId];
      if (assigned_reps && Array.isArray(assigned_reps) && assigned_reps.length > 0) {
        const oldTripReps = await tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
        await tx.runAsync('DELETE FROM trip_reps WHERE trip_id = ?', [tripId]);

        for (const oldR of oldTripReps) {
          repIdsToSync.push(oldR.rep_id);
        }

        for (const r of assigned_reps) {
          repIdsToSync.push(r.rep_id);
          const repUser = await tx.getAsync('SELECT default_commission_type, default_commission_value FROM users WHERE id = ?', [r.rep_id]);
          const cType = r.commission_type || repUser?.default_commission_type || 'fixed';
          const cVal = Number(r.commission_value !== undefined ? r.commission_value : (repUser?.default_commission_value || 0));
          const commAmount = (cType === 'percent') ? ((effectiveTotal * cVal) / 100) : cVal;
          const isPrimary = (r.rep_id === primaryRepId || r.is_primary) ? 1 : 0;

          await tx.runAsync(
            `INSERT INTO trip_reps (trip_id, rep_id, commission_type, commission_value, commission_amount, is_primary, is_settled)
             VALUES (?, ?, ?, ?, ?, ?, 0)`,
            [tripId, r.rep_id, cType, cVal, commAmount, isPrimary]
          );
        }
      } else if (service_fee !== undefined) {
        const currentReps = await tx.allAsync('SELECT * FROM trip_reps WHERE trip_id = ?', [tripId]);
        for (const cr of currentReps) {
          repIdsToSync.push(cr.rep_id);
          const commAmount = (cr.commission_type === 'percent')
            ? ((effectiveTotal * Number(cr.commission_value || 0)) / 100)
            : Number(cr.commission_value || 0);
          await tx.runAsync('UPDATE trip_reps SET commission_amount = ? WHERE id = ?', [commAmount, cr.id]);
        }
      }

      if (status === 'paused') {
        await tx.runAsync(`UPDATE trips SET paused_at = COALESCE(paused_at, CURRENT_TIMESTAMP) WHERE id = ?`, [tripId]);
      } else if (status === 'in_progress') {
        await tx.runAsync(`UPDATE trips SET paused_at = NULL WHERE id = ?`, [tripId]);
      }

      await syncRepIsOnTrip(tx, repIdsToSync);

      if (customer_ids && Array.isArray(customer_ids)) {
        await tx.runAsync('DELETE FROM trip_customers WHERE trip_id = ?', [tripId]);
        for (const cId of customer_ids) {
          await tx.runAsync(
            'INSERT INTO trip_customers (trip_id, customer_id, status) VALUES (?, ?, "pending")',
            [tripId, cId]
          );
        }
      }

      // If items provided and trip is not yet settled/confirmed, adjust unsold inventory only & preserve sold qty
      if (items && Array.isArray(items) && !['settled', 'confirmed'].includes(existingTrip.status)) {
        const oldItems = await tx.allAsync('SELECT product_id, quantity_given, quantity_sold, from_invoice FROM trip_items WHERE trip_id = ?', [tripId]);
        const soldByProduct = new Map();
        for (const oldIt of oldItems) {
          soldByProduct.set(oldIt.product_id, (soldByProduct.get(oldIt.product_id) || 0) + Number(oldIt.quantity_sold || 0));
          if (!oldIt.from_invoice) {
            const unsoldRestore = Math.max(0, Number(oldIt.quantity_given || 0) - Number(oldIt.quantity_sold || 0));
            if (unsoldRestore > 0) {
              if (existingTrip.stock_source === 'vehicle' && existingTrip.vehicle_id) {
                await adjustVehicleProductStock(existingTrip.vehicle_id, oldIt.product_id, unsoldRestore, tx);
              } else {
                await tx.runAsync('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?', [unsoldRestore, oldIt.product_id]);
              }
            }
          }
        }
        await tx.runAsync('DELETE FROM trip_items WHERE trip_id = ?', [tripId]);

        for (const it of items) {
          const qty = Number(it.quantity || it.quantity_given || 0);
          const isFromInv = Boolean(it.from_invoice);
          if (!Number.isInteger(qty) || qty <= 0) {
            const err = new Error('الكمية للصنف يجب أن تكون عدداً صحيحاً موجباً');
            err.status = 400;
            throw err;
          }
          const prevSold = isFromInv ? qty : (soldByProduct.get(it.product_id) || 0);
          if (!isFromInv && qty < prevSold) {
            const err = new Error(`لا يمكن تقليل الكمية للصنف رقم ${it.product_id} عن الكمية المباعة بالفعل (${prevSold})`);
            err.status = 400;
            throw err;
          }
          await tx.runAsync(
            'INSERT INTO trip_items (trip_id, product_id, quantity_given, quantity_sold, quantity_returned, difference, from_invoice) VALUES (?, ?, ?, ?, 0, 0, ?)',
            [tripId, it.product_id, qty, prevSold, isFromInv ? 1 : 0]
          );
          if (!isFromInv) {
            const deltaToDeduct = qty - prevSold;
            if (deltaToDeduct > 0) {
              if (existingTrip.stock_source === 'vehicle' && existingTrip.vehicle_id) {
                await adjustVehicleProductStock(existingTrip.vehicle_id, it.product_id, -deltaToDeduct, tx);
              } else {
                const upd = await tx.runAsync(
                  `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND (item_type = 'service' OR stock_quantity >= ?)`,
                  [deltaToDeduct, it.product_id, deltaToDeduct]
                );
                if (!upd || upd.changes !== 1) {
                  const err = new Error(`رصيد المخزن غير كافٍ للصنف رقم ${it.product_id}`);
                  err.status = 400;
                  throw err;
                }
              }
            }
          }
        }
      }

      return tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
    });

    const io = req.app.get('io');
    if (io) {
      let target = io.to('role:admin').to('perm:active-trips').to('perm:work-plan');
      for (const r of updatedRepsList) {
        target = target.to(`user:${r.rep_id}`);
      }
      target.emit('trip-updated', { tripId: Number(tripId) });
      for (const r of updatedRepsList) {
        io.to(`user:${r.rep_id}`).emit(`rep-notification-${r.rep_id}`, {
          type: 'work_order_updated',
          tripId: Number(tripId),
          message: `تم تعديل بيانات أمر الشغل #${tripId}`
        });
      }
    }

    res.json({ success: true, message: 'تم تعديل أمر الشغل وتحديث العمولات بنجاح', tripId: Number(tripId) });
  } catch (err) {
    console.error('Error updating trip:', err);
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: 'خطأ في تحديث أمر الشغل' });
  }
});

// POST /api/trips/:id/prepare (Rep or Admin marks work order as prepared / مجهز)
router.post('/:id/prepare', verifyToken, async (req, res) => {
  const tripId = req.params.id;
  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const isAssigned = (trip.rep_id === req.user.id) || 
      await db.getAsync('SELECT 1 FROM trip_reps WHERE trip_id = ? AND rep_id = ?', [tripId, req.user.id]);
    if (req.user.role !== 'admin' && !isAssigned) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتجهيز هذا الأمر' });
    }

    if (['confirmed', 'settled'].includes(trip.status)) {
      return res.status(400).json({ success: false, message: 'لا يمكن إعادة تجهيز أمر شغل معتمد أو مسوّى بالفعل' });
    }

    // Calculate total order amount
    const invTotalRow = await db.getAsync('SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE trip_id = ?', [tripId]);
    const finalTotal = (invTotalRow && Number(invTotalRow.total) > 0) ? Number(invTotalRow.total) : Number(trip.service_fee || 0);

    const repsRows = await db.runInTransaction(async (tx) => {
      const claim = await tx.runAsync(`
        UPDATE trips 
        SET status = 'prepared', 
            work_order_status = 'prepared',
            total_amount = ?
        WHERE id = ? AND status NOT IN ('confirmed', 'settled')
      `, [finalTotal, tripId]);
      if (!claim || claim.changes !== 1) {
        const err = new Error('حالة أمر الشغل لا تسمح بالتجهيز');
        err.status = 409;
        throw err;
      }

      const rows = await tx.allAsync('SELECT * FROM trip_reps WHERE trip_id = ?', [tripId]);
      for (const r of rows) {
        const commAmount = (r.commission_type === 'percent')
          ? ((finalTotal * Number(r.commission_value || 0)) / 100)
          : Number(r.commission_value || 0);
        await tx.runAsync('UPDATE trip_reps SET commission_amount = ? WHERE id = ?', [commAmount, r.id]);
      }
      await syncRepIsOnTrip(tx, [trip.rep_id, ...rows.map(r => r.rep_id)]);
      return rows;
    });

    const io = req.app.get('io');
    if (io) {
      let target = io.to('role:admin').to('perm:active-trips').to('perm:work-plan');
      for (const r of repsRows) {
        target = target.to(`user:${r.rep_id}`);
      }
      target.emit('trip-prepared', { tripId: Number(tripId), prepared_by: req.user.name, total_amount: finalTotal });
      for (const r of repsRows) {
        io.to(`user:${r.rep_id}`).emit(`rep-notification-${r.rep_id}`, {
          type: 'work_order_prepared',
          tripId: Number(tripId),
          message: `تم تجهيز أمر الشغل #${tripId} وبانتظار اعتماد الإدارة النهائي`
        });
      }
    }

    res.json({
      success: true,
      message: '✅ تم إتمام وتجهيز أمر الشغل بنجاح، وأصبح بحالة (مجهز) ويمكن تعديله لحين اعتماده من الإدارة.',
      status: 'prepared',
      total_amount: finalTotal
    });
  } catch (err) {
    console.error('Error preparing trip:', err);
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: 'فشل في تجهيز أمر الشغل' });
  }
});

// POST /api/trips/:id/confirm (Admin / Manager confirms the prepared work order)
router.post('/:id/confirm', verifyToken, requireAdmin, async (req, res) => {
  const tripId = req.params.id;
  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    if (trip.status === 'confirmed' || trip.work_order_status === 'confirmed' || trip.status === 'settled') {
      return res.status(409).json({ success: false, message: 'تم اعتماد أمر الشغل هذا بالفعل ولا يمكن تكرار الاعتماد' });
    }

    const pendingConfirmPrepared = await preparePendingTripInvoice(trip, req.user);
    let committedConfirmInv = null;

    // Calculate total order amount (including any pending converted invoice about to commit)
    const invTotalRow = await db.getAsync('SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE trip_id = ?', [tripId]);
    const pendingInvTotal = pendingConfirmPrepared ? Number(pendingConfirmPrepared.netTotal || 0) : 0;
    const finalTotal = (invTotalRow && Number(invTotalRow.total) > 0)
      ? (Number(invTotalRow.total) + pendingInvTotal)
      : (pendingInvTotal > 0 ? pendingInvTotal : Number(trip.service_fee || 0));

    const settledReps = await db.runInTransaction(async (tx) => {
      if (pendingConfirmPrepared) {
        committedConfirmInv = await commitPendingTripInvoiceInTx({
          tx,
          tripId: trip.id,
          prepared: pendingConfirmPrepared
        });
      }

      const claim = await tx.runAsync(`
        UPDATE trips 
        SET status = 'confirmed',
            work_order_status = 'confirmed',
            total_amount = ?,
            confirmed_at = CURRENT_TIMESTAMP,
            confirmed_by = ?,
            confirmed_by_name = ?,
            end_time = COALESCE(end_time, CURRENT_TIMESTAMP)
        WHERE id = ? AND status NOT IN ('confirmed', 'settled') AND COALESCE(work_order_status, '') != 'confirmed'
      `, [finalTotal, req.user.id, req.user.name, tripId]);

      if (!claim || claim.changes !== 1) {
        const err = new Error('تم اعتماد أمر الشغل هذا بالفعل');
        err.status = 409;
        throw err;
      }

      // Fetch assigned reps inside transaction
      let repsRows = await tx.allAsync(`
        SELECT tr.*, u.name as rep_name, u.employment_type
        FROM trip_reps tr
        JOIN users u ON u.id = tr.rep_id
        WHERE tr.trip_id = ?
      `, [tripId]);

      // If no trip_reps exist (legacy trip), create one for trip.rep_id
      if (repsRows.length === 0 && trip.rep_id) {
        const u = await tx.getAsync('SELECT id, name, employment_type, default_commission_type, default_commission_value FROM users WHERE id = ?', [trip.rep_id]);
        if (u) {
          const cType = u.default_commission_type || 'fixed';
          const cVal = Number(u.default_commission_value || 0);
          const amt = cType === 'percent' ? ((finalTotal * cVal) / 100) : cVal;
          await tx.runAsync(
            'INSERT INTO trip_reps (trip_id, rep_id, commission_type, commission_value, commission_amount, is_primary, is_settled) VALUES (?, ?, ?, ?, ?, 1, 0)',
            [tripId, u.id, cType, cVal, amt]
          );
          repsRows.push({
            id: 0,
            rep_id: u.id,
            rep_name: u.name,
            employment_type: u.employment_type || 'salary',
            commission_type: cType,
            commission_value: cVal,
            commission_amount: amt,
            is_settled: 0
          });
        }
      }

      const settledList = [];
      for (const r of repsRows) {
        let commAmount = 0;
        if (r.commission_type === 'item_commissions') {
          const soldItems = await tx.allAsync(`
            SELECT ti.quantity_sold, p.name, p.unit_price, p.purchase_price,
                   p.commission_type as commission_type, p.commission_value as commission_value, p.commission_base as commission_base
            FROM trip_items ti
            JOIN products p ON p.id = ti.product_id
            WHERE ti.trip_id = ? AND ti.quantity_sold > 0
          `, [tripId]);
          for (const it of soldItems) {
            const { amount } = computeProductLineCommission({
              product: it,
              quantity: it.quantity_sold,
              sellPrice: it.unit_price
            });
            commAmount += amount;
          }
          commAmount = Math.round(commAmount * 100) / 100;
        } else if (r.commission_type === 'percent') {
          commAmount = ((finalTotal * Number(r.commission_value || 0)) / 100);
        } else {
          commAmount = Number(r.commission_value || 0);
        }

        if (r.employment_type === 'piece_rate') {
          // Guard against double payout if rep row was already settled
          const repUpd = await tx.runAsync(`
            UPDATE trip_reps 
            SET commission_amount = ?, is_settled = 1, settled_at = CURRENT_TIMESTAMP
            WHERE trip_id = ? AND rep_id = ? AND COALESCE(is_settled, 0) = 0
          `, [commAmount, tripId, r.rep_id]);

          if (repUpd && repUpd.changes === 1) {
            await tx.runAsync(`
              UPDATE users 
              SET piece_rate_balance = piece_rate_balance + ?
              WHERE id = ?
            `, [commAmount, r.rep_id]);

            await tx.runAsync(`
              INSERT INTO piece_rate_payouts (rep_id, trip_id, amount, commission_type, commission_value, paid_by, paid_by_name, notes)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `, [r.rep_id, tripId, commAmount, r.commission_type, r.commission_value, req.user.id, req.user.name, `محاسبة فورية لأمر شغل مؤكد #${tripId}`]);
          }

          settledList.push({ rep_id: r.rep_id, rep_name: r.rep_name, commission_amount: commAmount, employment_type: 'piece_rate', is_settled: 1 });
        } else {
          await tx.runAsync(`
            UPDATE trip_reps 
            SET commission_amount = ?, is_settled = 0
            WHERE trip_id = ? AND rep_id = ?
          `, [commAmount, tripId, r.rep_id]);

          settledList.push({ rep_id: r.rep_id, rep_name: r.rep_name, commission_amount: commAmount, employment_type: 'salary', is_settled: 0 });
        }
      }

      await syncRepIsOnTrip(tx, [trip.rep_id, ...repsRows.map(r => r.rep_id)]);

      return settledList;
    });

    const io = req.app.get('io');
    if (committedConfirmInv && pendingConfirmPrepared) {
      await finalizeDirectInvoicePostCommit({
        invoiceId: committedConfirmInv.invoiceId,
        prepared: pendingConfirmPrepared,
        completeInvoice: committedConfirmInv.completeInvoice,
        io
      });
    }

    if (io) {
      let target = io.to('role:admin').to('perm:active-trips').to('perm:work-plan').to('perm:settlement');
      for (const r of settledReps) {
        target = target.to(`user:${r.rep_id}`);
      }
      target.emit('trip-confirmed', { 
        tripId: Number(tripId), 
        confirmed_by: req.user.name, 
        total_amount: finalTotal,
        settled_reps: settledReps 
      });

      for (const r of settledReps) {
        io.to(`user:${r.rep_id}`).emit(`rep-notification-${r.rep_id}`, {
          type: 'work_order_confirmed',
          tripId: Number(tripId),
          amount: r.commission_amount,
          message: `تم تأكيد واعتماد أمر الشغل #${tripId}. قيمة العمولة المستحقة: ${r.commission_amount.toFixed(2)} ج.م`
        });
      }
    }

    res.json({
      success: true,
      message: '🎉 تم تأكيد واعتماد أمر الشغل بنجاح، وتمت محاسبة المناديب بالقطعة فورياً!',
      status: 'confirmed',
      total_amount: finalTotal,
      settled_reps: settledReps
    });
  } catch (err) {
    console.error('Error confirming trip:', err);
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    res.status(500).json({ success: false, message: 'فشل في اعتماد أمر الشغل' });
  }
});

// PUT /api/trips/:id/maintenance - Rep/Technician updates device specs, serial, status, notes
router.put('/:id/maintenance', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { device_model, serial_number, maintenance_status, maintenance_notes, technician_notes } = req.body;

    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [id]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const hasOpsPerm = Array.isArray(req.user.permissions) && (req.user.permissions.includes('work-plan') || req.user.permissions.includes('active-trips'));
    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !hasOpsPerm && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتعديل هذا الأمر' });
    }

    if (req.user.role === 'rep') {
      if (trip.category === 'maintenance') {
        const invCheck = await db.getAsync('SELECT COUNT(*) as c FROM invoices WHERE trip_id = ?', [id]);
        if (trip.maintenance_status === 'delivered' || ['confirmed', 'settled'].includes(trip.status) || Number(invCheck?.c || 0) > 0) {
          return res.status(403).json({
            success: false,
            message: 'محظور: لا يمكن للمندوب تعديل بيانات أمر الصيانة بعد إتمام الفاتورة والتسليم للعميل'
          });
        }
      }
      if (trip.status === 'in_progress') {
        const arrivedCustomer = await db.getAsync(
          'SELECT 1 FROM trip_customers WHERE trip_id = ? AND arrived_at IS NOT NULL LIMIT 1',
          [id]
        );
        const anyCustomers = await db.getAsync('SELECT 1 FROM trip_customers WHERE trip_id = ? LIMIT 1', [id]);
        if (anyCustomers && !arrivedCustomer) {
          return res.status(403).json({
            success: false,
            requires_arrival: true,
            message: 'لا يمكن التعديل قبل الوصول إلى مقر العميل وتأكيد الوصول أولاً'
          });
        }
      }
    }

    await db.runAsync(`
      UPDATE trips
      SET device_model = ?,
          serial_number = ?,
          maintenance_status = ?,
          maintenance_notes = ?,
          technician_notes = ?
      WHERE id = ?
    `, [
      device_model !== undefined ? String(device_model).trim() : (trip.device_model || ''),
      serial_number !== undefined ? String(serial_number).trim() : (trip.serial_number || ''),
      maintenance_status || trip.maintenance_status || 'received',
      maintenance_notes !== undefined ? String(maintenance_notes).trim() : (trip.maintenance_notes || ''),
      technician_notes !== undefined ? String(technician_notes).trim() : (trip.technician_notes || ''),
      id
    ]);

    const updatedTrip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [id]);

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:active-trips').to('perm:work-plan').to(`user:${trip.rep_id}`).emit('trip-maintenance-updated', { tripId: Number(id), trip: updatedTrip });
    }

    res.json({
      success: true,
      message: 'تم تحديث بيانات وتقرير الصيانة بنجاح',
      trip: updatedTrip
    });
  } catch (err) {
    console.error('Error updating maintenance:', err);
    res.status(500).json({ success: false, message: 'فشل في تحديث بيانات الصيانة' });
  }
});

// POST /api/trips/:id/request-fee-change - Rep requests admin approval to change service fee
router.post('/:id/request-fee-change', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { requested_fee, reason } = req.body;

    const newFee = Number(requested_fee);
    if (isNaN(newFee) || newFee < 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال سعر صيانة صالح' });
    }

    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [id]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const hasOpsPerm = Array.isArray(req.user.permissions) && (req.user.permissions.includes('work-plan') || req.user.permissions.includes('active-trips'));
    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !hasOpsPerm && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتعديل هذا الأمر' });
    }

    if (req.user.role === 'rep' && trip.category === 'maintenance') {
      return res.status(403).json({
        success: false,
        message: 'محظور: الأسعار محددة من الإدارة ولا يمكن للمندوب طلب تعديل سعر الصيانة'
      });
    }

    // Get customer info
    const tripCust = await db.getAsync(`
      SELECT tc.customer_id, c.name as customer_name, c.business_name
      FROM trip_customers tc
      JOIN customers c ON c.id = tc.customer_id
      WHERE tc.trip_id = ?
      LIMIT 1
    `, [id]);

    const customerId = tripCust ? tripCust.customer_id : 1;
    const customerName = tripCust ? tripCust.customer_name : 'العميل';
    const businessName = tripCust ? tripCust.business_name : '';
    const rep = await db.getAsync('SELECT name, phone FROM users WHERE id = ?', [req.user.id]);

    const result = await db.runAsync(`
      INSERT INTO discount_requests (
        rep_id, customer_id, trip_id, subtotal, requested_discount, status, reason,
        request_type, old_value, requested_value, approved_value, device_model, serial_number
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?, 'service_fee', ?, ?, 0, ?, ?)
    `, [
      req.user.id,
      customerId,
      Number(id),
      trip.service_fee || 0,
      0,
      reason ? String(reason).trim() : '',
      trip.service_fee || 0,
      newFee,
      trip.device_model || '',
      trip.serial_number || ''
    ]);

    const reqId = result.lastID;

    const payload = {
      id: reqId,
      request_type: 'service_fee',
      rep_id: req.user.id,
      rep_name: rep ? rep.name : 'الفني',
      rep_phone: rep ? rep.phone : '',
      customer_id: customerId,
      customer_name: customerName,
      business_name: businessName,
      trip_id: Number(id),
      old_value: trip.service_fee || 0,
      requested_value: newFee,
      device_model: trip.device_model || '',
      serial_number: trip.serial_number || '',
      reason: reason || '',
      created_at: new Date().toISOString()
    };

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:work-plan').emit('new-discount-request', payload);
      io.to('role:admin').to('perm:work-plan').emit('new-fee-change-request', payload);
    }

    res.status(201).json({
      success: true,
      request_id: reqId,
      status: 'pending',
      message: 'تم إرسال طلب تعديل سعر الصيانة للإدارة بنجاح',
      request: payload
    });
  } catch (err) {
    console.error('Error requesting fee change:', err);
    res.status(500).json({ success: false, message: 'فشل في إرسال طلب تعديل السعر' });
  }
});

// POST /api/trips/:id/promote - Promote completed inspection -> setup, or setup -> installation on the SAME work order
router.post('/:id/promote', verifyToken, requireAdmin, async (req, res) => {
  const tripId = req.params.id;
  const {
    target_category,
    service_fee = 0,
    maintenance_notes = '',
    device_model,
    order_type,
    vehicle_id,
    initial_status = 'preparing'
  } = req.body || {};

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const allowedNext = trip.category === 'inspection'
      ? 'setup'
      : trip.category === 'setup'
      ? 'installation'
      : null;

    if (!allowedNext || target_category !== allowedNext) {
      return res.status(400).json({
        success: false,
        message: trip.category === 'inspection'
          ? 'يمكن تحويل أمر المعاينة إلى أمر (تجهيزات) فقط، ثم بعد إتمامه يمكن تحويله إلى (تركيب)'
          : trip.category === 'setup'
          ? 'يمكن تحويل أمر التجهيزات إلى أمر (تركيب) فقط بعد إتمامه'
          : 'التحويل متاح فقط من المعاينة إلى التجهيزات، ومن التجهيزات إلى التركيب'
      });
    }

    const invCountRow = await db.getAsync('SELECT COUNT(*) as c FROM invoices WHERE trip_id = ?', [tripId]);
    const isCurrentStageCompleted =
      ['confirmed', 'settled', 'returned', 'prepared'].includes(trip.status) ||
      trip.maintenance_status === 'delivered' ||
      Number(invCountRow?.c || 0) > 0;

    if (!isCurrentStageCompleted) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكن تحويل أمر الشغل للمرحلة التالية قبل إتمام المرحلة الحالية أولاً'
      });
    }

    const feeNum = Math.max(0, Number(service_fee || 0) || 0);
    const nextStatus = initial_status === 'pending_start' ? 'pending_start' : 'preparing';

    let existingHistory = [];
    try {
      existingHistory = trip.stage_history_json ? JSON.parse(trip.stage_history_json) : [];
      if (!Array.isArray(existingHistory)) existingHistory = [];
    } catch (_) {
      existingHistory = [];
    }

    existingHistory.push({
      from_category: trip.category,
      to_category: target_category,
      previous_status: trip.status,
      previous_service_fee: Number(trip.service_fee || 0),
      previous_notes: trip.maintenance_notes || '',
      previous_technician_notes: trip.technician_notes || '',
      promoted_at: new Date().toISOString(),
      promoted_by: req.user.name
    });

    let resolvedVehicleId = vehicle_id !== undefined ? (vehicle_id ? Number(vehicle_id) : null) : (trip.vehicle_id || null);
    let resolvedVehicleName = trip.vehicle_name || '';
    if (resolvedVehicleId) {
      const vRow = await db.getAsync('SELECT id, name, plate_number FROM side_warehouses WHERE id = ?', [resolvedVehicleId]);
      if (vRow) {
        resolvedVehicleName = `${vRow.name}${vRow.plate_number ? ` (${vRow.plate_number})` : ''}`;
      }
    } else {
      resolvedVehicleName = '';
    }

    const nextOrderType = order_type || (resolvedVehicleId ? 'both' : 'service');

    const assignedRepIds = await db.runInTransaction(async (tx) => {
      await tx.runAsync(`
        UPDATE trips
        SET category = ?,
            order_type = ?,
            status = ?,
            work_order_status = ?,
            maintenance_status = 'received',
            service_fee = ?,
            total_amount = ?,
            device_model = ?,
            maintenance_notes = ?,
            technician_notes = '',
            vehicle_id = ?,
            vehicle_name = ?,
            stage_history_json = ?,
            end_time = NULL
        WHERE id = ?
      `, [
        target_category,
        nextOrderType,
        nextStatus,
        nextStatus,
        feeNum,
        feeNum,
        device_model !== undefined ? String(device_model).trim() : (trip.device_model || ''),
        maintenance_notes !== undefined ? String(maintenance_notes).trim() : (trip.maintenance_notes || ''),
        resolvedVehicleId,
        resolvedVehicleName,
        JSON.stringify(existingHistory),
        tripId
      ]);

      await tx.runAsync(
        `UPDATE trip_customers SET status = 'pending', arrived_at = NULL, arrived_lat = NULL, arrived_lng = NULL WHERE trip_id = ?`,
        [tripId]
      );

      const repsRows = await tx.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      const allIds = [...new Set([trip.rep_id, ...repsRows.map(r => r.rep_id)].filter(Boolean))];
      await syncRepIsOnTrip(tx, allIds);
      return allIds;
    });

    const stageLabel = target_category === 'setup' ? 'تجهيزات' : 'تركيب';
    const io = req.app.get('io');
    if (io) {
      let target = io.to('role:admin').to('perm:work-plan').to('perm:active-trips').to('perm:dispatch');
      for (const rId of assignedRepIds) {
        target = target.to(`user:${rId}`);
      }
      target.emit('trip-promoted', {
        tripId: Number(tripId),
        from_category: trip.category,
        target_category,
        status: nextStatus
      });
      for (const rId of assignedRepIds) {
        io.to(`user:${rId}`).emit(`rep-notification-${rId}`, {
          type: 'work_order_promoted',
          tripId: Number(tripId),
          category: target_category,
          message: `تمت ترقية أمر الشغل #أمر-${tripId} إلى مرحلة (${stageLabel}) — يجب تجهيزه الآن`
        });
      }
    }

    const updatedTrip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    res.json({
      success: true,
      message: `تم تحويل نفس أمر الشغل (#أمر-${tripId}) إلى مرحلة (${stageLabel}) بنجاح!`,
      trip: updatedTrip
    });
  } catch (err) {
    console.error('Error promoting work order:', err);
    res.status(500).json({ success: false, message: 'فشل في تحويل مرحلة أمر الشغل' });
  }
});

// GET /api/trips/:id/stock-statement - the invoice items that must travel with this work order,
// with the serials struck on the invoice and what is still missing from the vehicle.
router.get('/:id/stock-statement', verifyToken, async (req, res) => {
  const tripId = req.params.id;

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    const hasOpsPerm = Array.isArray(req.user.permissions) &&
      ['work-plan', 'dispatch', 'side-warehouse', 'inventory-audit'].some((p) => req.user.permissions.includes(p));
    if (req.user.role !== 'admin' && !assignedRep && !hasOpsPerm) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بعرض بيان هذا الأمر' });
    }

    let payload = trip.pending_invoice_payload;
    if (typeof payload === 'string' && payload.trim()) {
      try {
        payload = JSON.parse(payload);
      } catch (_) {
        payload = null;
      }
    }

    const shortagesResult = trip.vehicle_id
      ? await computeVehicleStockShortages({
          vehicleId: Number(trip.vehicle_id),
          pendingInvoicePayload: payload
        })
      : { requiredItems: [], shortages: [] };

    const serialsByProduct = new Map();
    for (const item of (payload && Array.isArray(payload.items) ? payload.items : [])) {
      if (Array.isArray(item?.serial_numbers) && item.serial_numbers.length > 0) {
        serialsByProduct.set(
          Number(item.product_id),
          item.serial_numbers.map((sn) => String(sn).trim()).filter(Boolean)
        );
      }
    }

    const pendingRequests = await db.allAsync(
      "SELECT id, product_id, quantity, status FROM stock_requests WHERE trip_id = ? AND status = 'pending'",
      [Number(tripId)]
    );
    const pendingByProduct = new Map((pendingRequests || []).map((row) => [Number(row.product_id), row]));

    const lines = (shortagesResult.requiredItems || []).map((item) => ({
      ...item,
      serial_numbers: serialsByProduct.get(Number(item.product_id)) || [],
      pending_request_id: pendingByProduct.get(Number(item.product_id))?.id || null
    }));

    const vehicle = trip.vehicle_id
      ? await db.getAsync('SELECT id, name FROM side_warehouses WHERE id = ?', [Number(trip.vehicle_id)])
      : null;

    res.json({
      success: true,
      trip: {
        id: trip.id,
        status: trip.status,
        category: trip.category,
        vehicle_id: trip.vehicle_id,
        stock_source: trip.stock_source
      },
      vehicle,
      lines,
      shortages_count: (shortagesResult.shortages || []).length,
      pending_requests: (pendingRequests || []).length,
      ready_for_field: (shortagesResult.shortages || []).length === 0
    });
  } catch (err) {
    console.error('Error building stock statement:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر إنشاء بيان أمر الشغل') });
  }
});

// POST /api/trips/:id/stock-requests/from-statement - one transfer request per missing item
router.post('/:id/stock-requests/from-statement', verifyToken, async (req, res) => {
  const tripId = req.params.id;

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    const hasOpsPerm = Array.isArray(req.user.permissions) &&
      ['work-plan', 'dispatch', 'side-warehouse', 'inventory-audit'].some((p) => req.user.permissions.includes(p));
    if (req.user.role !== 'admin' && !assignedRep && !hasOpsPerm) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بطلب تحويل لهذا الأمر' });
    }

    if (trip.stock_source !== 'vehicle' || !trip.vehicle_id) {
      return res.status(400).json({ success: false, message: 'أمر الشغل غير مرتبط بعربية — لا حاجة لطلب تحويل' });
    }

    let payload = trip.pending_invoice_payload;
    if (typeof payload === 'string' && payload.trim()) {
      try {
        payload = JSON.parse(payload);
      } catch (_) {
        payload = null;
      }
    }
    if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
      return res.status(400).json({ success: false, message: 'لا توجد أصناف مسجلة على هذا الأمر لطلب تحويلها' });
    }

    const { shortages } = await computeVehicleStockShortages({
      vehicleId: Number(trip.vehicle_id),
      pendingInvoicePayload: payload
    });

    if (!shortages || shortages.length === 0) {
      return res.json({
        success: true,
        created: 0,
        skipped: 0,
        insufficient: 0,
        requests: [],
        message: 'كل أصناف الفاتورة متوفرة في العربية — لا حاجة لطلب تحويل'
      });
    }

    const serialsByProduct = new Map();
    for (const item of payload.items) {
      if (Array.isArray(item?.serial_numbers) && item.serial_numbers.length > 0) {
        serialsByProduct.set(Number(item.product_id), item.serial_numbers.map((sn) => String(sn).trim()).filter(Boolean));
      }
    }

    const existing = await db.allAsync(
      "SELECT product_id FROM stock_requests WHERE trip_id = ? AND status = 'pending'",
      [Number(tripId)]
    );
    const existingProducts = new Set((existing || []).map((row) => Number(row.product_id)));

    const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const created = [];
    const skipped = [];
    const insufficient = [];

    for (const item of shortages) {
      const productId = Number(item.product_id);
      if (existingProducts.has(productId)) {
        skipped.push({ product_id: productId, product_name: item.product_name });
        continue;
      }
      if (Number(item.main_stock_qty) < Number(item.shortage_qty)) {
        insufficient.push({
          product_id: productId,
          product_name: item.product_name,
          shortage_qty: item.shortage_qty,
          main_stock_qty: item.main_stock_qty
        });
        continue;
      }

      const requestNumber = `SRQ-${dateStr}-${Math.floor(1000 + Math.random() * 9000)}`;
      const serials = (serialsByProduct.get(productId) || []).slice(0, Number(item.shortage_qty));
      const serialsJson = serials.length > 0 ? JSON.stringify(serials) : null;

      const ins = await db.runAsync(
        `INSERT INTO stock_requests
           (request_number, product_id, from_warehouse, to_warehouse, side_warehouse_id, to_side_warehouse_id,
            trip_id, quantity, serial_numbers, notes, requested_by_user_id, status)
         VALUES (?, ?, 'main', 'side', ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          requestNumber,
          productId,
          Number(trip.vehicle_id),
          Number(trip.vehicle_id),
          Number(tripId),
          Number(item.shortage_qty),
          serialsJson,
          `طلب تحويل آلي من بيان أمر الشغل #${tripId}`,
          req.user.id
        ]
      );

      created.push({
        id: ins.lastID,
        request_number: requestNumber,
        product_id: productId,
        product_name: item.product_name,
        quantity: Number(item.shortage_qty)
      });
    }

    const io = req.app.get('io');
    if (io && created.length > 0) {
      io.to('role:admin').to('perm:side-warehouse').to('perm:inventory-audit')
        .to(`user:${trip.rep_id}`)
        .emit('stock-requests-created-from-statement', {
          tripId: Number(tripId),
          count: created.length,
          requests: created
        });
    }

    const parts = [];
    if (created.length) parts.push(`تم إنشاء ${created.length} طلب تحويل`);
    if (skipped.length) parts.push(`${skipped.length} لديه طلب قائم بالفعل`);
    if (insufficient.length) parts.push(`${insufficient.length} غير متوفر بالمخزن الرئيسي`);

    res.status(created.length > 0 ? 201 : 200).json({
      success: true,
      created: created.length,
      skipped: skipped.length,
      insufficient: insufficient.length,
      requests: created,
      insufficient_items: insufficient,
      message: parts.join(' — ') || 'لا جديد'
    });
  } catch (err) {
    console.error('Error creating stock requests from statement:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر إنشاء طلبات التحويل') });
  }
});

// POST /api/trips/:id/stage - move a maintenance work order forward (never backwards).
// Used by the rep app when real work starts, so the stage does not have to be set by hand.
router.post('/:id/stage', verifyToken, async (req, res) => {
  const tripId = req.params.id;
  const { stage } = req.body || {};

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'أمر الشغل غير موجود' });
    }

    const assignedRep = await isUserAssignedToTrip(trip, req.user.id);
    if (req.user.role !== 'admin' && !assignedRep) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتحديث مرحلة هذا الأمر' });
    }

    const changed = await advanceMaintenanceStatus(db, trip, String(stage || ''));

    const io = req.app.get('io');
    if (changed && io) {
      io.to('role:admin').to('perm:work-plan').to('perm:active-trips').emit('trip-stage-advanced', {
        tripId: Number(tripId),
        stage,
        maintenance_status: trip.maintenance_status
      });
    }

    res.json({ success: true, changed, maintenance_status: trip.maintenance_status });
  } catch (err) {
    console.error('Error advancing work order stage:', err);
    res.status(500).json({ success: false, message: safeErrorMessage(err, 'تعذر تحديث مرحلة أمر الشغل') });
  }
});

module.exports = router;


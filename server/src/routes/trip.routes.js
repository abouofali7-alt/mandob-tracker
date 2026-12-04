const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');
const {
  getCairoTimeData,
  getShiftContext,
  getAttendanceSettings,
  resolveEffectiveShift
} = require('../utils/shiftTime');
const { getVehicleProductQty, adjustVehicleProductStock } = require('../utils/vehicleStock');
const { computeProductLineCommission } = require('../utils/productCommission');

// POST /api/trips/dispatch (Admin assigns custody and customers/orders and starts trip)
router.post('/dispatch', verifyToken, requireAdmin, async (req, res) => {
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
    linked_invoice_number = ''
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

  if (order_type !== 'service' && !linked_invoice_id && (!items || !items.length)) {
    return res.status(400).json({ success: false, message: 'يرجى تحديد الأصناف وقطع الغيار المسلمة للمندوب' });
  }

  try {
    const { dateStr, timeStr } = getCairoTimeData();
    const companySettings = await getAttendanceSettings(db);

    // 1. Validate each rep in repList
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

      // Check if rep is already on an active trip (pending_start, in_progress, returned, prepared)
      const activeTrip = await db.getAsync(`
        SELECT t.id FROM trips t
        LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
        WHERE (t.rep_id = ? OR tr.rep_id = ?) 
          AND t.status IN ('pending_start', 'in_progress', 'returned', 'prepared')
        LIMIT 1
      `, [r.rep_id, r.rep_id, r.rep_id]);

      if (activeTrip) {
        return res.status(400).json({ 
          success: false, 
          message: `المندوب (${repUser.name}) لديه أمر شغل نشط بالفعل (#${activeTrip.id}) لم يتم اعتماده أو تسويته` 
        });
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

    // Verify stock availability & serial numbers for non-invoice custody items
    for (const item of items) {
      const prod = await db.getAsync('SELECT name, stock_quantity, has_serial FROM products WHERE id = ?', [item.product_id]);
      if (!prod) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${item.product_id} غير موجود` });
      }
      if (item.from_invoice) continue;

      const qty = Number(item.quantity);
      const availQty = effectiveStockSource === 'vehicle'
        ? await getVehicleProductQty(resolvedVehicleId, item.product_id)
        : Number(prod.stock_quantity || 0);

      if (availQty < qty) {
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

    // Begin Trip creation with status 'pending_start'
    const tripResult = await db.runAsync(
      `INSERT INTO trips (
        rep_id, status, work_order_status, category, notes, order_type, 
        maintenance_notes, service_fee, total_amount, device_model, serial_number, 
        maintenance_status, customer_location_id, customer_location_name, customer_location_address,
        assigned_reps_json, vehicle_id, vehicle_name, stock_source, linked_invoice_id, linked_invoice_number
      ) 
      VALUES (?, 'pending_start', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        primaryRepId, 
        validCategory,
        notes || '', 
        order_type, 
        maintenance_notes || '', 
        Number(service_fee || 0),
        Number(service_fee || 0),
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
        linked_invoice_id ? Number(linked_invoice_id) : null,
        linked_invoice_number ? String(linked_invoice_number).trim() : ''
      ]
    );
    const tripId = tripResult.lastID;

    if (linked_invoice_id) {
      try {
        await db.runAsync(
          `UPDATE invoices SET linked_work_order_id = ?, work_order_request_status = 'converted' WHERE id = ?`,
          [tripId, Number(linked_invoice_id)]
        );
      } catch (e) {}
    }

    // Insert Trip Items & deduct from chosen warehouse/vehicle stock (skip from_invoice items)
    for (const item of items) {
      const qty = Number(item.quantity);
      const isFromInvoice = Boolean(item.from_invoice);
      const cleanSerials = (item.serial_numbers && Array.isArray(item.serial_numbers))
        ? item.serial_numbers.map(s => String(s).trim())
        : null;
      const serialsJson = cleanSerials && cleanSerials.length > 0 ? JSON.stringify(cleanSerials) : null;

      await db.runAsync(
        `INSERT INTO trip_items (trip_id, product_id, quantity_given, quantity_sold, quantity_returned, difference, serial_numbers, from_invoice)
         VALUES (?, ?, ?, ?, 0, 0, ?, ?)`,
        [tripId, item.product_id, qty, isFromInvoice ? qty : 0, serialsJson, isFromInvoice ? 1 : 0]
      );

      if (!isFromInvoice) {
        if (effectiveStockSource === 'vehicle' && resolvedVehicleId) {
          await adjustVehicleProductStock(resolvedVehicleId, item.product_id, -qty);
        } else {
          await db.runAsync(
            `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ?`,
            [qty, item.product_id]
          );
        }

        // Update product_serials to 'with_rep' linked to this trip
        if (cleanSerials && cleanSerials.length > 0) {
          for (const sn of cleanSerials) {
            await db.runAsync(
              `UPDATE product_serials 
               SET status = 'with_rep', used_trip_id = ?, notes = COALESCE(notes || ' ', '') || ?
               WHERE product_id = ? AND serial_number = ?`,
              [tripId, `خرج في عهدة أمر شغل #${tripId}`, item.product_id, sn]
            );
          }
        }
      }
    }

    // Insert Assigned Trip Customers if specified by Admin
    if (customer_ids && Array.isArray(customer_ids)) {
      for (const cId of customer_ids) {
        await db.runAsync(
          `INSERT INTO trip_customers (trip_id, customer_id, status, customer_location_id, customer_location_name, customer_location_address) VALUES (?, ?, 'pending', ?, ?, ?)`,
          [tripId, cId, resCustLocId, resCustLocName, resCustLocAddress]
        );
      }
    }

    // Insert multi-reps into trip_reps junction table and calculate estimated commissions
    for (const r of repList) {
      const repUser = await db.getAsync('SELECT default_commission_type, default_commission_value FROM users WHERE id = ?', [r.rep_id]);
      const cType = r.commission_type || repUser?.default_commission_type || 'fixed';
      const cVal = Number(r.commission_value !== undefined ? r.commission_value : (repUser?.default_commission_value || 0));
      const estAmount = cType === 'percent' ? ((Number(service_fee || 0) * cVal) / 100) : cVal;
      const isPrimary = (r.rep_id === primaryRepId || r.is_primary) ? 1 : 0;

      await db.runAsync(
        `INSERT INTO trip_reps (trip_id, rep_id, commission_type, commission_value, commission_amount, is_primary, is_settled)
         VALUES (?, ?, ?, ?, ?, ?, 0)`,
        [tripId, r.rep_id, cType, cVal, estAmount, isPrimary]
      );

      await db.runAsync(`UPDATE users SET is_on_trip = 1 WHERE id = ?`, [r.rep_id]);
    }

    // Real-time notifications to ALL assigned reps
    const io = req.app.get('io');
    if (io) {
      const repIds = repList.map(r => r.rep_id);
      io.emit('trip-dispatched', { 
        tripId, 
        rep_id: primaryRepId, 
        rep_ids: repIds, 
        category: validCategory, 
        status: 'pending_start' 
      });

      for (const rId of repIds) {
        io.emit(`rep-notification-${rId}`, {
          type: 'work_order_dispatched',
          tripId,
          category: validCategory,
          message: `تم إسناد أمر شغل جديد لك (#${tripId})`
        });
      }
    }

    res.status(201).json({ 
      success: true, 
      message: 'تم تسليم العهدة واعتماد أمر الشغل وإشعار كافة المناديب بنجاح', 
      tripId,
      assigned_reps_count: repList.length
    });
  } catch (err) {
    console.error('Dispatch error:', err);
    res.status(500).json({ success: false, message: 'خطأ في إنشاء الرحلة والعهدة: ' + err.message });
  }
});

// POST /api/trips/:id/start (Rep confirms departure & starts the trip)
router.post('/:id/start', verifyToken, async (req, res) => {
  const tripId = req.params.id;

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'الرحلة غير موجودة' });
    }

    if (req.user.role !== 'admin' && trip.rep_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك ببدء هذه الرحلة' });
    }

    if (trip.status !== 'pending_start') {
      return res.status(400).json({ success: false, message: 'الرحلة مبدوءة بالفعل أو تم الانتهاء منها' });
    }

    const { latitude, longitude } = req.body || {};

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

    await db.runAsync(
      `UPDATE trips SET status = 'in_progress', start_time = CURRENT_TIMESTAMP WHERE id = ?`,
      [tripId]
    );

    // Save initial departure point in location_logs
    if (startLat && startLng) {
      await db.runAsync(
        `INSERT INTO location_logs (trip_id, rep_id, latitude, longitude, speed, battery, recorded_at)
         VALUES (?, ?, ?, ?, 0, 100, CURRENT_TIMESTAMP)`,
        [tripId, trip.rep_id, startLat, startLng]
      );
      await db.runAsync(
        `UPDATE users SET current_lat = ?, current_lng = ?, last_active = CURRENT_TIMESTAMP WHERE id = ?`,
        [startLat, startLng, trip.rep_id]
      );
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('trip-started', {
        tripId: Number(tripId),
        rep_id: trip.rep_id,
        start_time: new Date().toISOString(),
        startLat,
        startLng
      });
      io.emit('live-tracking-update', {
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

    res.json({ success: true, message: 'تم بدء الرحلة بنجاح وبدء تتبع الـ GPS المباشر' });
  } catch (err) {
    console.error('Start trip error:', err);
    res.status(500).json({ success: false, message: 'خطأ في بدء الرحلة' });
  }
});

// GET /api/trips/active (Admin gets all active trips: pending_start, in_progress, returned)
router.get('/active', verifyToken, requireAdmin, async (req, res) => {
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
      WHERE t.status IN ('pending_start', 'in_progress', 'returned', 'prepared', 'confirmed')
      ORDER BY t.start_time DESC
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

// GET /api/trips/my-active (Rep gets their current active custody & assigned customers/orders)
router.get('/my-active', verifyToken, async (req, res) => {
  try {
    const trip = await db.getAsync(`
      SELECT t.* FROM trips t
      LEFT JOIN trip_reps tr ON tr.trip_id = t.id AND tr.rep_id = ?
      WHERE (t.rep_id = ? OR tr.rep_id = ?) 
        AND t.status IN ('pending_start', 'in_progress', 'returned', 'prepared')
      ORDER BY t.id DESC LIMIT 1
    `, [req.user.id, req.user.id, req.user.id]);

    if (!trip) {
      return res.json({ success: true, trip: null, custody: [], assigned_customers: [] });
    }

    // Get assigned custody items with remaining calculations & active custody serials
    const items = await db.allAsync(`
      SELECT ti.id, ti.trip_id, ti.product_id, ti.quantity_given, ti.quantity_sold,
             (ti.quantity_given - ti.quantity_sold) as quantity_remaining,
             ti.serial_numbers,
             p.name as product_name, p.code as product_code, p.unit_price, p.unit, p.has_serial
      FROM trip_items ti
      JOIN products p ON p.id = ti.product_id
      WHERE ti.trip_id = ?
    `, [trip.id]);

    for (const item of items) {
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

        db.runAsync(
          `UPDATE customers SET latitude = ?, longitude = ? WHERE id = ? AND (latitude IS NULL OR longitude IS NULL)`,
          [lat, lng, s.customer_id]
        ).catch(() => {});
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

    res.json({
      success: true,
      trip,
      custody: items,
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

    await db.runAsync(`UPDATE trips SET status = 'returned' WHERE id = ?`, [tripId]);

    const io = req.app.get('io');
    if (io) {
      io.emit('rep-returned-to-base', { tripId, rep_id: trip.rep_id });
    }

    res.json({ success: true, message: 'تم تسجيل العودة للمقر بنجاح، يرجى التوجه لتسوية العهدة' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في تسجيل العودة' });
  }
});

// POST /api/trips/:id/settle (Admin performs final end-of-day custody settlement)
router.post('/:id/settle', verifyToken, requireAdmin, async (req, res) => {
  const tripId = req.params.id;
  const { returns, cash_collected, notes } = req.body;

  try {
    const trip = await db.getAsync('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'الرحلة غير موجودة' });
    }

    // Process each return item
    for (const ret of returns) {
      const pId = ret.product_id;
      const returnedQty = Number(ret.quantity_returned || 0);

      const item = await db.getAsync(
        'SELECT quantity_given, quantity_sold, from_invoice FROM trip_items WHERE trip_id = ? AND product_id = ?',
        [tripId, pId]
      );

      if (item && !item.from_invoice) {
        const expectedRemaining = item.quantity_given - item.quantity_sold;
        const diff = returnedQty - expectedRemaining;

        await db.runAsync(
          `UPDATE trip_items 
           SET quantity_returned = ?, difference = ?
           WHERE trip_id = ? AND product_id = ?`,
          [returnedQty, diff, tripId, pId]
        );

        // Return actual returned items back to source warehouse / vehicle stock
        if (returnedQty > 0) {
          if (trip.stock_source === 'vehicle' && trip.vehicle_id) {
            await adjustVehicleProductStock(trip.vehicle_id, pId, returnedQty);
          } else {
            await db.runAsync(
              `UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?`,
              [returnedQty, pId]
            );
          }
        }
      }
    }

    // Return any remaining unsold serials from this trip back to warehouse in_stock
    await db.runAsync(
      `UPDATE product_serials 
       SET status = 'in_stock', used_trip_id = NULL, notes = COALESCE(notes || ' ', '') || ?
       WHERE used_trip_id = ? AND status = 'with_rep'`,
      [`تم إرجاعه للمخزن بتسوية أمر شغل #${tripId}`, tripId]
    );

    // Mark trip as settled
    await db.runAsync(
      `UPDATE trips 
       SET status = 'settled', end_time = CURRENT_TIMESTAMP, cash_collected = ?, notes = ?
       WHERE id = ?`,
      [Number(cash_collected || 0), notes || trip.notes || '', tripId]
    );

    // Free rep from trip
    await db.runAsync(`UPDATE users SET is_on_trip = 0 WHERE id = ?`, [trip.rep_id]);

    const io = req.app.get('io');
    if (io) {
      io.emit('trip-settled', { tripId, rep_id: trip.rep_id });
    }

    res.json({ success: true, message: 'تم إتمام تسوية العهدة بنجاح وإرجاع البضاعة للمخزن' });
  } catch (err) {
    console.error('Settlement error:', err);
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


// GET /api/trips/device-history/:serial (Fetch complete maintenance history for a device by serial number)
router.get('/device-history/:serial', async (req, res) => {
  const serial = req.params.serial ? String(req.params.serial).trim() : '';
  if (!serial) {
    return res.status(400).json({ success: false, message: 'يرجى تقديم الرقم التسلسلي (السيريال) للجهاز' });
  }

  try {
    const trips = await db.allAsync(`
      SELECT t.*, u.name as rep_name, u.phone as rep_phone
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
        SELECT ti.*, p.name as product_name, p.code as product_code, p.unit_price, p.unit
        FROM trip_items ti
        JOIN products p ON p.id = ti.product_id
        WHERE ti.trip_id = ?
      `, [trip.id]);

      trip.assigned_customers = await db.allAsync(`
        SELECT tc.id as trip_customer_id, tc.status as delivery_status,
               c.id as customer_id, c.name as customer_name, c.business_name, c.phone, c.address,
               c.latitude, c.longitude, c.notes as customer_notes
        FROM trip_customers tc
        JOIN customers c ON c.id = tc.customer_id
        WHERE tc.trip_id = ?
      `, [trip.id]);
    }

    const latestModel = trips.find(t => t.device_model)?.device_model || '';
    const latestCustomer = trips.find(t => t.assigned_customers && t.assigned_customers[0])?.assigned_customers[0] || null;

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
    const invTotalRow = await db.getAsync('SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE trip_id = ?', [tripId]);
    const effectiveTotal = (invTotalRow && Number(invTotalRow.total) > 0) ? Number(invTotalRow.total) : newServiceFee;

    // Handle primary rep ID
    let primaryRepId = rep_id !== undefined ? Number(rep_id) : existingTrip.rep_id;
    if (assigned_reps && Array.isArray(assigned_reps) && assigned_reps.length > 0) {
      primaryRepId = Number(assigned_reps.find(r => r.is_primary)?.rep_id || assigned_reps[0].rep_id);
    }

    // Update main trip details
    await db.runAsync(`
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
    if (assigned_reps && Array.isArray(assigned_reps) && assigned_reps.length > 0) {
      // Free old reps if they were removed
      const oldTripReps = await db.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      await db.runAsync('DELETE FROM trip_reps WHERE trip_id = ?', [tripId]);

      for (const r of assigned_reps) {
        const repUser = await db.getAsync('SELECT default_commission_type, default_commission_value FROM users WHERE id = ?', [r.rep_id]);
        const cType = r.commission_type || repUser?.default_commission_type || 'fixed';
        const cVal = Number(r.commission_value !== undefined ? r.commission_value : (repUser?.default_commission_value || 0));
        const commAmount = (cType === 'percent') ? ((effectiveTotal * cVal) / 100) : cVal;
        const isPrimary = (r.rep_id === primaryRepId || r.is_primary) ? 1 : 0;

        await db.runAsync(
          `INSERT INTO trip_reps (trip_id, rep_id, commission_type, commission_value, commission_amount, is_primary, is_settled)
           VALUES (?, ?, ?, ?, ?, ?, 0)`,
          [tripId, r.rep_id, cType, cVal, commAmount, isPrimary]
        );
        await db.runAsync('UPDATE users SET is_on_trip = 1 WHERE id = ?', [r.rep_id]);
      }
    } else if (service_fee !== undefined) {
      // Recalculate existing reps' commissions if service fee changed
      const currentReps = await db.allAsync('SELECT * FROM trip_reps WHERE trip_id = ?', [tripId]);
      for (const cr of currentReps) {
        const commAmount = (cr.commission_type === 'percent')
          ? ((effectiveTotal * Number(cr.commission_value || 0)) / 100)
          : Number(cr.commission_value || 0);
        await db.runAsync('UPDATE trip_reps SET commission_amount = ? WHERE id = ?', [commAmount, cr.id]);
      }
    }

    // If customer_ids provided, sync trip_customers
    if (customer_ids && Array.isArray(customer_ids)) {
      await db.runAsync('DELETE FROM trip_customers WHERE trip_id = ?', [tripId]);
      for (const cId of customer_ids) {
        await db.runAsync(
          'INSERT INTO trip_customers (trip_id, customer_id, status) VALUES (?, ?, "pending")',
          [tripId, cId]
        );
      }
    }

    // If items provided and trip is not yet settled, adjust inventory carefully
    if (items && Array.isArray(items) && existingTrip.status !== 'settled') {
      // 1. Restore previous non-invoice quantities to source stock
      const oldItems = await db.allAsync('SELECT product_id, quantity_given, from_invoice FROM trip_items WHERE trip_id = ?', [tripId]);
      for (const oldIt of oldItems) {
        if (!oldIt.from_invoice) {
          if (existingTrip.stock_source === 'vehicle' && existingTrip.vehicle_id) {
            await adjustVehicleProductStock(existingTrip.vehicle_id, oldIt.product_id, oldIt.quantity_given);
          } else {
            await db.runAsync('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?', [oldIt.quantity_given, oldIt.product_id]);
          }
        }
      }
      await db.runAsync('DELETE FROM trip_items WHERE trip_id = ?', [tripId]);

      // 2. Insert new items and deduct non-invoice items from stock
      for (const it of items) {
        const qty = Number(it.quantity || it.quantity_given || 0);
        const isFromInv = Boolean(it.from_invoice);
        if (qty > 0) {
          await db.runAsync(
            'INSERT INTO trip_items (trip_id, product_id, quantity_given, quantity_sold, quantity_returned, difference, from_invoice) VALUES (?, ?, ?, ?, 0, 0, ?)',
            [tripId, it.product_id, qty, isFromInv ? qty : 0, isFromInv ? 1 : 0]
          );
          if (!isFromInv) {
            if (existingTrip.stock_source === 'vehicle' && existingTrip.vehicle_id) {
              await adjustVehicleProductStock(existingTrip.vehicle_id, it.product_id, -qty);
            } else {
              await db.runAsync('UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ?', [qty, it.product_id]);
            }
          }
        }
      }
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('trip-updated', { tripId: Number(tripId) });
      const currentReps = await db.allAsync('SELECT rep_id FROM trip_reps WHERE trip_id = ?', [tripId]);
      for (const r of currentReps) {
        io.emit(`rep-notification-${r.rep_id}`, {
          type: 'work_order_updated',
          tripId: Number(tripId),
          message: `تم تعديل بيانات أمر الشغل #${tripId}`
        });
      }
    }

    res.json({ success: true, message: 'تم تعديل أمر الشغل وتحديث العمولات بنجاح', tripId: Number(tripId) });
  } catch (err) {
    console.error('Error updating trip:', err);
    res.status(500).json({ success: false, message: 'خطأ في تحديث أمر الشغل: ' + err.message });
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

    // Calculate total order amount
    const invTotalRow = await db.getAsync('SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE trip_id = ?', [tripId]);
    const finalTotal = (invTotalRow && Number(invTotalRow.total) > 0) ? Number(invTotalRow.total) : Number(trip.service_fee || 0);

    await db.runAsync(`
      UPDATE trips 
      SET status = 'prepared', 
          work_order_status = 'prepared',
          total_amount = ?
      WHERE id = ?
    `, [finalTotal, tripId]);

    // Recalculate commissions for all assigned reps
    const repsRows = await db.allAsync('SELECT * FROM trip_reps WHERE trip_id = ?', [tripId]);
    for (const r of repsRows) {
      const commAmount = (r.commission_type === 'percent')
        ? ((finalTotal * Number(r.commission_value || 0)) / 100)
        : Number(r.commission_value || 0);
      await db.runAsync('UPDATE trip_reps SET commission_amount = ? WHERE id = ?', [commAmount, r.id]);
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('trip-prepared', { tripId: Number(tripId), prepared_by: req.user.name, total_amount: finalTotal });
      for (const r of repsRows) {
        io.emit(`rep-notification-${r.rep_id}`, {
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

    // Calculate total order amount
    const invTotalRow = await db.getAsync('SELECT COALESCE(SUM(total_amount), 0) as total FROM invoices WHERE trip_id = ?', [tripId]);
    const finalTotal = (invTotalRow && Number(invTotalRow.total) > 0) ? Number(invTotalRow.total) : Number(trip.service_fee || 0);

    await db.runAsync(`
      UPDATE trips 
      SET status = 'confirmed',
          work_order_status = 'confirmed',
          total_amount = ?,
          confirmed_at = CURRENT_TIMESTAMP,
          confirmed_by = ?,
          confirmed_by_name = ?,
          end_time = COALESCE(end_time, CURRENT_TIMESTAMP)
      WHERE id = ?
    `, [finalTotal, req.user.id, req.user.name, tripId]);

    // Fetch assigned reps
    let repsRows = await db.allAsync(`
      SELECT tr.*, u.name as rep_name, u.employment_type
      FROM trip_reps tr
      JOIN users u ON u.id = tr.rep_id
      WHERE tr.trip_id = ?
    `, [tripId]);

    // If no trip_reps exist (legacy trip), create one for trip.rep_id
    if (repsRows.length === 0 && trip.rep_id) {
      const u = await db.getAsync('SELECT id, name, employment_type, default_commission_type, default_commission_value FROM users WHERE id = ?', [trip.rep_id]);
      if (u) {
        const cType = u.default_commission_type || 'fixed';
        const cVal = Number(u.default_commission_value || 0);
        const amt = cType === 'percent' ? ((finalTotal * cVal) / 100) : cVal;
        await db.runAsync(
          'INSERT INTO trip_reps (trip_id, rep_id, commission_type, commission_value, commission_amount, is_primary) VALUES (?, ?, ?, ?, ?, 1)',
          [tripId, u.id, cType, cVal, amt]
        );
        repsRows.push({
          id: 0,
          rep_id: u.id,
          rep_name: u.name,
          employment_type: u.employment_type || 'salary',
          commission_type: cType,
          commission_value: cVal,
          commission_amount: amt
        });
      }
    }

    const settledReps = [];
    for (const r of repsRows) {
      let commAmount = 0;
      if (r.commission_type === 'item_commissions') {
        try {
          const soldItems = await db.allAsync(`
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
        } catch (commErr) {
          console.error('Error calculating trip item commissions:', commErr);
        }
      } else if (r.commission_type === 'percent') {
        commAmount = ((finalTotal * Number(r.commission_value || 0)) / 100);
      } else {
        commAmount = Number(r.commission_value || 0);
      }

      if (r.employment_type === 'piece_rate') {
        // Immediate settlement for piece-rate rep
        await db.runAsync(`
          UPDATE trip_reps 
          SET commission_amount = ?, is_settled = 1, settled_at = CURRENT_TIMESTAMP
          WHERE trip_id = ? AND rep_id = ?
        `, [commAmount, tripId, r.rep_id]);

        await db.runAsync(`
          UPDATE users 
          SET piece_rate_balance = piece_rate_balance + ?,
              is_on_trip = 0
          WHERE id = ?
        `, [commAmount, r.rep_id]);

        await db.runAsync(`
          INSERT INTO piece_rate_payouts (rep_id, trip_id, amount, commission_type, commission_value, paid_by, paid_by_name, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [r.rep_id, tripId, commAmount, r.commission_type, r.commission_value, req.user.id, req.user.name, `محاسبة فورية لأمر شغل مؤكد #${tripId}`]);

        settledReps.push({ rep_id: r.rep_id, rep_name: r.rep_name, commission_amount: commAmount, employment_type: 'piece_rate', is_settled: 1 });
      } else {
        // Salary rep: commission recorded
        await db.runAsync(`
          UPDATE trip_reps 
          SET commission_amount = ?, is_settled = 0
          WHERE trip_id = ? AND rep_id = ?
        `, [commAmount, tripId, r.rep_id]);

        await db.runAsync('UPDATE users SET is_on_trip = 0 WHERE id = ?', [r.rep_id]);

        settledReps.push({ rep_id: r.rep_id, rep_name: r.rep_name, commission_amount: commAmount, employment_type: 'salary', is_settled: 0 });
      }
    }

    // Free all assigned reps
    for (const r of repsRows) {
      await db.runAsync('UPDATE users SET is_on_trip = 0 WHERE id = ?', [r.rep_id]);
    }
    await db.runAsync('UPDATE users SET is_on_trip = 0 WHERE id = ?', [trip.rep_id]);

    const io = req.app.get('io');
    if (io) {
      io.emit('trip-confirmed', { 
        tripId: Number(tripId), 
        confirmed_by: req.user.name, 
        total_amount: finalTotal,
        settled_reps: settledReps 
      });

      for (const r of settledReps) {
        io.emit(`rep-notification-${r.rep_id}`, {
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
    res.status(500).json({ success: false, message: 'فشل في اعتماد أمر الشغل: ' + err.message });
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

    if (req.user.role === 'rep' && trip.rep_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتعديل هذا الأمر' });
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
      io.emit('trip-maintenance-updated', { tripId: Number(id), trip: updatedTrip });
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

    if (req.user.role === 'rep' && trip.rep_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتعديل هذا الأمر' });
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
      io.emit('new-discount-request', payload);
      io.emit('new-fee-change-request', payload);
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

module.exports = router;


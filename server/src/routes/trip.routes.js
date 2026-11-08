const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// POST /api/trips/dispatch (Admin assigns custody and customers/orders and starts trip)
router.post('/dispatch', verifyToken, requireAdmin, async (req, res) => {
  const { rep_id, items, customer_ids, notes } = req.body;
  // items: [{ product_id, quantity }]
  // customer_ids: [1, 2, 3] (Optional or Required assigned order destinations)

  if (!rep_id || !items || !items.length) {
    return res.status(400).json({ success: false, message: 'يرجى اختيار المندوب وتحديد المنتجات المسلمة كعهدة' });
  }

  try {
    // Check if rep is already on a trip
    const activeTrip = await db.getAsync(`SELECT id FROM trips WHERE rep_id = ? AND status != 'settled'`, [rep_id]);
    if (activeTrip) {
      return res.status(400).json({ success: false, message: 'المندوب لديه رحلة/عهدة نشطة بالفعل لم تتم تسويتها' });
    }

    // Verify stock availability for all items
    for (const item of items) {
      const prod = await db.getAsync('SELECT name, stock_quantity FROM products WHERE id = ?', [item.product_id]);
      if (!prod) {
        return res.status(400).json({ success: false, message: `المنتج رقم ${item.product_id} غير موجود` });
      }
      if (prod.stock_quantity < Number(item.quantity)) {
        return res.status(400).json({ 
          success: false, 
          message: `الكمية المطلوبة من (${prod.name}) تتجاوز رصيد المخزن المتاح (${prod.stock_quantity})` 
        });
      }
    }

    // Begin Trip creation with status 'pending_start'
    const tripResult = await db.runAsync(
      `INSERT INTO trips (rep_id, status, notes) VALUES (?, 'pending_start', ?)`,
      [rep_id, notes || '']
    );
    const tripId = tripResult.lastID;

    // Insert Trip Items & deduct from warehouse stock
    for (const item of items) {
      const qty = Number(item.quantity);
      await db.runAsync(
        `INSERT INTO trip_items (trip_id, product_id, quantity_given, quantity_sold, quantity_returned, difference)
         VALUES (?, ?, ?, 0, 0, 0)`,
        [tripId, item.product_id, qty]
      );

      // Deduct from warehouse
      await db.runAsync(
        `UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ?`,
        [qty, item.product_id]
      );
    }

    // Insert Assigned Trip Customers if specified by Admin
    if (customer_ids && Array.isArray(customer_ids)) {
      for (const cId of customer_ids) {
        await db.runAsync(
          `INSERT INTO trip_customers (trip_id, customer_id, status) VALUES (?, ?, 'pending')`,
          [tripId, cId]
        );
      }
    }

    // Update rep status
    await db.runAsync(`UPDATE users SET is_on_trip = 1 WHERE id = ?`, [rep_id]);

    // Socket notification
    const io = req.app.get('io');
    if (io) {
      io.emit('trip-dispatched', { tripId, rep_id, status: 'pending_start' });
    }

    res.status(201).json({ success: true, message: 'تم تسليم العهدة وتحديد العملاء بنجاح وبانتظار انطلاق المندوب', tripId });
  } catch (err) {
    console.error('Dispatch error:', err);
    res.status(500).json({ success: false, message: 'خطأ في إنشاء الرحلة والعهدة' });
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

    await db.runAsync(
      `UPDATE trips SET status = 'in_progress', start_time = CURRENT_TIMESTAMP WHERE id = ?`,
      [tripId]
    );

    const io = req.app.get('io');
    if (io) {
      io.emit('trip-started', {
        tripId: Number(tripId),
        rep_id: trip.rep_id,
        start_time: new Date().toISOString()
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
             u.current_lat, u.current_lng, u.last_active
      FROM trips t
      JOIN users u ON u.id = t.rep_id
      WHERE t.status IN ('pending_start', 'in_progress', 'returned')
      ORDER BY t.start_time DESC
    `);

    // Fetch items, invoices, and assigned customers for each trip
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
               c.id as customer_id, c.name as customer_name, c.business_name, c.phone, c.address,
               c.latitude, c.longitude, c.notes as customer_notes
        FROM trip_customers tc
        JOIN customers c ON c.id = tc.customer_id
        WHERE tc.trip_id = ?
      `, [trip.id]);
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
      SELECT * FROM trips 
      WHERE rep_id = ? AND status IN ('pending_start', 'in_progress', 'returned')
      ORDER BY id DESC LIMIT 1
    `, [req.user.id]);

    if (!trip) {
      return res.json({ success: true, trip: null, custody: [], assigned_customers: [] });
    }

    // Get assigned custody items with remaining calculations
    const items = await db.allAsync(`
      SELECT ti.id, ti.trip_id, ti.product_id, ti.quantity_given, ti.quantity_sold,
             (ti.quantity_given - ti.quantity_sold) as quantity_remaining,
             p.name as product_name, p.code as product_code, p.unit_price, p.unit
      FROM trip_items ti
      JOIN products p ON p.id = ti.product_id
      WHERE ti.trip_id = ?
    `, [trip.id]);

    // Get assigned customers/orders for this trip (Locations sent by Admin)
    const assignedCustomers = await db.allAsync(`
      SELECT tc.id as trip_customer_id, tc.status as delivery_status, tc.invoice_id,
             c.id as customer_id, c.name as customer_name, c.business_name, c.phone, c.address,
             c.latitude, c.longitude, c.notes as customer_notes
      FROM trip_customers tc
      JOIN customers c ON c.id = tc.customer_id
      WHERE tc.trip_id = ?
    `, [trip.id]);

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
      assigned_customers: assignedCustomers,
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
        'SELECT quantity_given, quantity_sold FROM trip_items WHERE trip_id = ? AND product_id = ?',
        [tripId, pId]
      );

      if (item) {
        const expectedRemaining = item.quantity_given - item.quantity_sold;
        const diff = returnedQty - expectedRemaining;

        await db.runAsync(
          `UPDATE trip_items 
           SET quantity_returned = ?, difference = ?
           WHERE trip_id = ? AND product_id = ?`,
          [returnedQty, diff, tripId, pId]
        );

        // Return actual returned items back to warehouse stock
        if (returnedQty > 0) {
          await db.runAsync(
            `UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?`,
            [returnedQty, pId]
          );
        }
      }
    }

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
    }

    res.json({ success: true, trips });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل الرحلات' });
  }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// In-memory simulation timer
let activeSimulationTimer = null;

// GET /api/tracking/active-reps (Admin gets live location of all reps)
router.get('/active-reps', verifyToken, requireAdmin, async (req, res) => {
  try {
    const reps = await db.allAsync(`
      SELECT u.id, u.name, u.username, u.phone, u.is_on_trip, u.current_lat, u.current_lng, u.last_active,
             t.id as active_trip_id, t.start_time as trip_start_time, t.status as trip_status
      FROM users u
      LEFT JOIN trips t ON t.rep_id = u.id AND t.status IN ('in_progress', 'returned')
      WHERE u.role = 'rep' AND u.status = 'active'
    `);
    res.json({ success: true, reps });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات التتبع للمناديب' });
  }
});

// GET /api/tracking/trip-trail/:tripId (Admin gets route path of a trip)
router.get('/trip-trail/:tripId', verifyToken, requireAdmin, async (req, res) => {
  const tripId = req.params.tripId;
  try {
    const logs = await db.allAsync(`
      SELECT latitude, longitude, speed, battery, recorded_at
      FROM location_logs
      WHERE trip_id = ?
      ORDER BY id ASC
    `, [tripId]);

    const salesPoints = await db.allAsync(`
      SELECT inv.id, inv.invoice_number, inv.total_amount, inv.lat_at_sale as latitude, inv.lng_at_sale as longitude,
             inv.created_at, c.business_name, c.name as customer_name
      FROM invoices inv
      JOIN customers c ON c.id = inv.customer_id
      WHERE inv.trip_id = ? AND inv.lat_at_sale IS NOT NULL
    `, [tripId]);

    // Also get assigned customer stops for this trip
    const assignedStops = await db.allAsync(`
      SELECT tc.id as trip_customer_id, tc.status as delivery_status,
             c.id, c.name, c.business_name, c.phone, c.address, c.latitude, c.longitude
      FROM trip_customers tc
      JOIN customers c ON c.id = tc.customer_id
      WHERE tc.trip_id = ?
    `, [tripId]);

    res.json({ success: true, trail: logs, salesPoints, assignedStops });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب مسار الرحلة' });
  }
});

// POST /api/tracking/update-location (REST location update)
router.post('/update-location', verifyToken, async (req, res) => {
  const { latitude, longitude, speed, heading, battery } = req.body;

  if (!latitude || !longitude) {
    return res.status(400).json({ success: false, message: 'الإحداثيات مطلوبة' });
  }

  try {
    const lat = Number(latitude);
    const lng = Number(longitude);

    // Update user's current coordinates & timestamp
    await db.runAsync(
      `UPDATE users 
       SET current_lat = ?, current_lng = ?, last_active = CURRENT_TIMESTAMP 
       WHERE id = ?`,
      [lat, lng, req.user.id]
    );

    // If on a trip, log to location_logs
    const trip = await db.getAsync(
      `SELECT id FROM trips WHERE rep_id = ? AND status IN ('in_progress', 'returned')`,
      [req.user.id]
    );

    if (trip) {
      await db.runAsync(
        `INSERT INTO location_logs (trip_id, rep_id, latitude, longitude, speed, battery)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [trip.id, req.user.id, lat, lng, Number(speed || 0), battery ? Number(battery) : null]
      );
    }

    // Broadcast via socket
    const io = req.app.get('io');
    if (io) {
      io.emit('rep-location-update', {
        rep_id: req.user.id,
        rep_name: req.user.name,
        latitude: lat,
        longitude: lng,
        speed: speed || 0,
        heading: heading != null ? Number(heading) : null,
        battery: battery || null,
        trip_id: trip ? trip.id : null,
        timestamp: new Date().toISOString()
      });
    }

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'خطأ في تحديث الموقع' });
  }
});

// POST /api/tracking/simulate-movement (Trigger moving car along realistic road path)
router.post('/simulate-movement', verifyToken, async (req, res) => {
  const { rep_id, enable } = req.body;
  const io = req.app.get('io');

  if (activeSimulationTimer) {
    clearInterval(activeSimulationTimer);
    activeSimulationTimer = null;
  }

  if (!enable) {
    return res.json({ success: true, message: 'تم إيقاف المحاكاة' });
  }

  // Get active trip
  const repUser = await db.getAsync('SELECT * FROM users WHERE id = ?', [rep_id || 2]);
  const trip = await db.getAsync(
    `SELECT id FROM trips WHERE rep_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1`,
    [repUser.id]
  );

  if (!trip) {
    return res.status(400).json({ success: false, message: 'المندوب ليس لديه رحلة نشطة حالياً' });
  }

  // Waypoints along a real driving road in 6th of October / Giza (Mehwar / Waslet Dahshur)
  const routePoints = [
    [29.9424, 30.9175],
    [29.9442, 30.9198],
    [29.9465, 30.9230],
    [29.9490, 30.9272],
    [29.9520, 30.9320],
    [29.9555, 30.9375],
    [29.9590, 30.9430],
    [29.9630, 30.9490],
    [29.9675, 30.9550],
    [29.9720, 30.9610],
    [29.9760, 30.9665],
    [29.9800, 30.9720]
  ];

  let currentIdx = 0;

  activeSimulationTimer = setInterval(async () => {
    if (currentIdx >= routePoints.length) {
      currentIdx = 0; // Loop or reverse
    }

    const [lat, lng] = routePoints[currentIdx];
    const speed = Math.floor(35 + Math.random() * 15);

    // Save in DB
    await db.runAsync(
      `UPDATE users SET current_lat = ?, current_lng = ?, last_active = CURRENT_TIMESTAMP WHERE id = ?`,
      [lat, lng, repUser.id]
    );

    await db.runAsync(
      `INSERT INTO location_logs (trip_id, rep_id, latitude, longitude, speed) VALUES (?, ?, ?, ?, ?)`,
      [trip.id, repUser.id, lat, lng, speed]
    );

    // Broadcast
    if (io) {
      io.emit('rep-location-update', {
        rep_id: repUser.id,
        rep_name: repUser.name,
        latitude: lat,
        longitude: lng,
        speed: speed,
        trip_id: trip.id,
        timestamp: new Date().toISOString()
      });
    }

    currentIdx++;
  }, 2500);

  res.json({ success: true, message: 'تم تفعيل محاكاة حركة المندوب بنجاح وبدء بث المسار المباشر' });
});

module.exports = router;

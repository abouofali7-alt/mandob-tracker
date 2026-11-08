const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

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

    // Also get locations where invoices were created during this trip
    const salesPoints = await db.allAsync(`
      SELECT inv.id, inv.invoice_number, inv.total_amount, inv.lat_at_sale as latitude, inv.lng_at_sale as longitude,
             inv.created_at, c.business_name, c.name as customer_name
      FROM invoices inv
      JOIN customers c ON c.id = inv.customer_id
      WHERE inv.trip_id = ? AND inv.lat_at_sale IS NOT NULL
    `, [tripId]);

    res.json({ success: true, trail: logs, salesPoints });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب مسار الرحلة' });
  }
});

// POST /api/tracking/update-location (REST fallback)
router.post('/update-location', verifyToken, async (req, res) => {
  const { latitude, longitude, speed, battery } = req.body;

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

module.exports = router;

const { db } = require('../config/db');

function setupTrackingSocket(io) {
  io.on('connection', (socket) => {
    // console.log('Socket connected:', socket.id);

    // Rep sends location update
    socket.on('send-location', async (data) => {
      const { rep_id, latitude, longitude, speed, heading, battery, trip_id } = data;

      if (!rep_id || !latitude || !longitude) return;

      try {
        const lat = Number(latitude);
        const lng = Number(longitude);

        // Update user
        await db.runAsync(
          `UPDATE users SET current_lat = ?, current_lng = ?, last_active = CURRENT_TIMESTAMP WHERE id = ?`,
          [lat, lng, rep_id]
        );

        // If trip active, log coordinate (with stationary jitter prevention)
        if (trip_id) {
          const numSpeed = Number(speed || 0);
          const lastLog = await db.getAsync(
            `SELECT latitude, longitude FROM location_logs WHERE trip_id = ? ORDER BY id DESC LIMIT 1`,
            [trip_id]
          );
          let shouldLog = true;
          if (lastLog) {
            const dLat = (lat - lastLog.latitude) * 111000;
            const dLng = (lng - lastLog.longitude) * 111000 * Math.cos(lat * Math.PI / 180);
            const dist = Math.sqrt(dLat * dLat + dLng * dLng);
            if (dist < 8 && numSpeed < 3) {
              shouldLog = false; // Stationary drift filter
            }
          }
          if (shouldLog) {
            await db.runAsync(
              `INSERT INTO location_logs (trip_id, rep_id, latitude, longitude, speed, battery)
               VALUES (?, ?, ?, ?, ?, ?)`,
              [trip_id, rep_id, lat, lng, numSpeed, battery ? Number(battery) : null]
            );
          }
        }

        // Broadcast to admins
        io.emit('rep-location-update', {
          rep_id,
          latitude: lat,
          longitude: lng,
          speed: speed || 0,
          heading: heading != null ? Number(heading) : null,
          battery: battery || null,
          trip_id: trip_id || null,
          timestamp: new Date().toISOString()
        });
      } catch (err) {
        console.error('Socket location error:', err);
      }
    });

    socket.on('disconnect', () => {
      // Disconnected
    });
  });
}

module.exports = { setupTrackingSocket };

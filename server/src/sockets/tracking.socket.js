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

        // If trip active, log coordinate
        if (trip_id) {
          await db.runAsync(
            `INSERT INTO location_logs (trip_id, rep_id, latitude, longitude, speed, battery)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [trip_id, rep_id, lat, lng, Number(speed || 0), battery ? Number(battery) : null]
          );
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

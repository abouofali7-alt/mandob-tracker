const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET /api/settings/google-maps-key
router.get('/google-maps-key', verifyToken, async (req, res) => {
  try {
    const row = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'google_maps_api_key'`);
    res.json({
      success: true,
      key: row && row.value ? row.value.trim() : (process.env.GOOGLE_MAPS_API_KEY || '')
    });
  } catch (err) {
    console.error('Error fetching Google Maps API key:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب مفتاح خرائط Google' });
  }
});

// POST /api/settings/google-maps-key
router.post('/google-maps-key', verifyToken, requireAdmin, async (req, res) => {
  const { key } = req.body;
  const cleanKey = typeof key === 'string' ? key.trim() : '';

  try {
    await db.runAsync(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES ('google_maps_api_key', ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
    `, [cleanKey]);

    res.json({
      success: true,
      message: cleanKey ? 'تم حفظ مفتاح خرائط Google وتفعيله بنجاح' : 'تم مسح المفتاح والعودة للوضع التلقائي',
      key: cleanKey
    });
  } catch (err) {
    console.error('Error saving Google Maps API key:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ مفتاح خرائط Google' });
  }
});

module.exports = router;

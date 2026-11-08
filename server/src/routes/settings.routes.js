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

// GET /api/settings/mapbox-token
router.get('/mapbox-token', verifyToken, async (req, res) => {
  try {
    const row = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'mapbox_access_token'`);
    res.json({
      success: true,
      token: row && row.value ? row.value.trim() : (process.env.MAPBOX_ACCESS_TOKEN || '')
    });
  } catch (err) {
    console.error('Error fetching Mapbox token:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب توكن Mapbox' });
  }
});

// POST /api/settings/mapbox-token
router.post('/mapbox-token', verifyToken, requireAdmin, async (req, res) => {
  const { token } = req.body;
  const cleanToken = typeof token === 'string' ? token.trim() : '';

  try {
    await db.runAsync(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES ('mapbox_access_token', ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
    `, [cleanToken]);

    res.json({
      success: true,
      message: cleanToken ? 'تم حفظ وتفعيل توكن Mapbox بنجاح 🚀' : 'تم مسح التوكن والعودة للوضع التلقائي',
      token: cleanToken
    });
  } catch (err) {
    console.error('Error saving Mapbox token:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ توكن Mapbox' });
  }
});

// GET /api/settings/map-config
router.get('/map-config', verifyToken, async (req, res) => {
  try {
    const mapboxRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'mapbox_access_token'`);
    const googleRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'google_maps_api_key'`);
    const providerRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'preferred_map_provider'`);

    const mapboxToken = mapboxRow && mapboxRow.value ? mapboxRow.value.trim() : (process.env.MAPBOX_ACCESS_TOKEN || '');
    const googleKey = googleRow && googleRow.value ? googleRow.value.trim() : (process.env.GOOGLE_MAPS_API_KEY || '');
    
    // Default provider logic: preferred if set, otherwise mapbox if token exists, then google, then leaflet
    let activeProvider = providerRow && providerRow.value ? providerRow.value.trim() : '';
    if (!activeProvider) {
      if (mapboxToken) activeProvider = 'mapbox';
      else if (googleKey) activeProvider = 'google';
      else activeProvider = 'leaflet';
    }

    res.json({
      success: true,
      activeProvider,
      mapboxToken,
      googleMapsKey: googleKey
    });
  } catch (err) {
    console.error('Error fetching map configuration:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب إعدادات الخرائط' });
  }
});

// POST /api/settings/map-config
router.post('/map-config', verifyToken, requireAdmin, async (req, res) => {
  const { provider } = req.body;
  const cleanProvider = ['mapbox', 'google', 'leaflet'].includes(provider) ? provider : 'mapbox';

  try {
    await db.runAsync(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES ('preferred_map_provider', ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
    `, [cleanProvider]);

    res.json({
      success: true,
      message: 'تم تحديث مزود الخريطة الافتراضي بنجاح',
      provider: cleanProvider
    });
  } catch (err) {
    console.error('Error saving map provider:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ إعدادات مزود الخريطة' });
  }
});

module.exports = router;

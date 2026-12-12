const https = require('https');
const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');
const { validateSafeOutboundWebhookUrl } = require('../utils/securityHelpers');

// Simple per-user rate limiter for external geocoding queries
const placesRateMap = new Map();
function checkPlacesRateLimit(userId) {
  const now = Date.now();
  const key = String(userId);
  const entry = placesRateMap.get(key);
  if (!entry || now - entry.windowStart > 60000) {
    placesRateMap.set(key, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= 60) return false;
  entry.count += 1;
  return true;
}

async function resolveOrInitInboundSecret() {
  const envSec = process.env.MAKE_INBOUND_SECRET ? process.env.MAKE_INBOUND_SECRET.trim() : '';
  if (envSec) return envSec;
  const row = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'make_inbound_secret'`);
  if (row && row.value && row.value.trim()) return row.value.trim();
  const generated = crypto.randomBytes(24).toString('hex');
  await db.runAsync(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ('make_inbound_secret', ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO NOTHING`,
    [generated]
  );
  const fresh = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'make_inbound_secret'`);
  return fresh?.value || generated;
}

function constantTimeMatch(provided, expected) {
  if (!provided || !expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(expected.trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}


// Helper to perform resilient HTTPS GET request
function fetchExternalJson(url, headers = {}) {
  return new Promise((resolve) => {
    const req = https.get(url, { headers, timeout: 5000 }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { resolve(null); }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

// Helper to calculate distance in meters between two lat/lng coordinates (Haversine formula)
function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// --------------------------------------------------------------------------
// 1. POST /api/tracking/webhook OR /api/tracking/make-webhook
// Ingests clean GPS telemetry from Make (or mobile app / tracker) and broadcasts
// --------------------------------------------------------------------------
const handleLocationIngest = async (req, res) => {
  const io = req.app.get('io');
  const body = req.body || {};

  // Support flexible key names from Make / GPS hardware
  const rawRepId = body.rep_id || body.repId || body.userId || body.id;
  if (!rawRepId) {
    return res.status(400).json({
      success: false,
      message: 'معرّف المندوب مطلوب (rep_id)'
    });
  }
  const rep_id = Number(rawRepId);
  if (isNaN(rep_id) || rep_id <= 0) {
    return res.status(400).json({
      success: false,
      message: 'معرّف المندوب غير صالح'
    });
  }

  const latitude = parseFloat(body.latitude || body.lat);
  const longitude = parseFloat(body.longitude || body.lng || body.lon);
  const speed = parseFloat(body.speed || 0);
  const heading = body.heading != null ? parseFloat(body.heading) : null;
  const battery = body.battery != null ? parseInt(body.battery, 10) : null;
  const trip_id = body.trip_id ? parseInt(body.trip_id, 10) : null;
  const timestamp = body.timestamp || new Date().toISOString();

  if (isNaN(latitude) || isNaN(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return res.status(400).json({
      success: false,
      message: 'إحداثيات غير صحيحة (latitude و longitude خارج النطاق المسموح)'
    });
  }

  try {
    // 0. Verify that the rep user exists with role = 'rep'
    const user = await db.getAsync(`SELECT id, role FROM users WHERE id = ? AND status = 'active'`, [rep_id]);
    if (!user || user.role !== 'rep') {
      return res.status(404).json({
        success: false,
        message: 'تعذر مطابقة بيانات المندوب النشط'
      });
    }

    // 1. Resolve & authorize trip_id BEFORE mutating logs
    let activeTripId = trip_id;
    if (activeTripId) {
      const targetTrip = await db.getAsync(`SELECT id, rep_id, status FROM trips WHERE id = ?`, [activeTripId]);
      const isCoRep = targetTrip ? await db.getAsync(`SELECT 1 FROM trip_reps WHERE trip_id = ? AND rep_id = ?`, [activeTripId, rep_id]) : null;
      if (!targetTrip || (Number(targetTrip.rep_id) !== rep_id && !isCoRep)) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بتسجيل إحداثيات على هذه الرحلة' });
      }
      if (targetTrip.status !== 'in_progress') {
        activeTripId = null;
      }
    } else {
      const activeTripRow = await db.getAsync(
        `SELECT t.id FROM trips t
         LEFT JOIN trip_reps tr ON tr.trip_id = t.id
         WHERE (t.rep_id = ? OR tr.rep_id = ?) AND t.status = 'in_progress'
         ORDER BY t.id DESC LIMIT 1`,
        [rep_id, rep_id]
      );
      if (activeTripRow) {
        activeTripId = activeTripRow.id;
      }
    }

    // 2. Update latest coordinates on rep user record
    await db.runAsync(
      `UPDATE users 
       SET current_lat = ?, current_lng = ?, last_active = CURRENT_TIMESTAMP 
       WHERE id = ?`,
      [latitude, longitude, rep_id]
    );

    // 3. Stationary jitter filter for trip logs
    let savedToTrail = false;
    if (activeTripId) {
      const lastPoint = await db.getAsync(
        `SELECT latitude, longitude, speed FROM location_logs WHERE trip_id = ? ORDER BY id DESC LIMIT 1`,
        [activeTripId]
      );

      let shouldInsert = true;
      if (lastPoint) {
        const dist = getDistanceMeters(lastPoint.latitude, lastPoint.longitude, latitude, longitude);
        // If movement < 5 meters and speed < 3 km/h, ignore stationary noise
        if (dist < 5 && speed < 3) {
          shouldInsert = false;
        }
      }

      if (shouldInsert) {
        await db.runAsync(
          `INSERT INTO location_logs (trip_id, rep_id, latitude, longitude, speed, battery, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [activeTripId, rep_id, latitude, longitude, speed, battery, timestamp]
        );
        savedToTrail = true;
      }
    }

    // 4. Broadcast live update to Mapbox via Socket.io
    const payload = {
      rep_id,
      latitude,
      longitude,
      speed,
      heading,
      battery,
      trip_id: activeTripId,
      timestamp,
      savedToTrail
    };

    if (io) {
      io.to('tracking:viewers').to(`user:${rep_id}`).emit('live-tracking-update', payload);
      io.to('tracking:viewers').to(`user:${rep_id}`).emit('rep-location-update', payload);
    }

    return res.json({
      success: true,
      message: '✅ تم استقبال إحداثية الـ Webhook وتحديث خريطة Mapbox فورياً',
      data: payload
    });
  } catch (err) {
    console.error('Error ingesting location from Make:', err);
    return res.status(500).json({ success: false, message: 'خطأ داخلي أثناء معالجة الإحداثيات' });
  }
};

const verifyInboundWebhookSecret = async (req, res, next) => {
  try {
    const provided = req.headers['x-webhook-secret'] || req.query?.secret || req.body?.webhook_secret || req.body?.secret;
    const expected = await resolveOrInitInboundSecret();
    if (!constantTimeMatch(provided, expected)) {
      return res.status(401).json({ success: false, message: 'غير مصرح: مفتاح الـ Webhook غير صحيح أو مفقود (X-Webhook-Secret)' });
    }
    return next();
  } catch (err) {
    return res.status(500).json({ success: false, message: 'خطأ في التحقق من صلاحية الـ Webhook' });
  }
};

router.post('/make-webhook', verifyInboundWebhookSecret, handleLocationIngest);
router.post('/webhook', verifyInboundWebhookSecret, handleLocationIngest);

// 1.1 Direct Authenticated Live Ping from Rep App/PWA
router.post('/rep-ping', verifyToken, async (req, res) => {
  if (req.user && req.user.id) {
    req.body.rep_id = req.user.id;
  }
  return handleLocationIngest(req, res);
});

// --------------------------------------------------------------------------
// 2. GET /api/tracking/live
// Returns all reps with their latest live position and active trip status
// --------------------------------------------------------------------------
router.get('/live', verifyToken, requireAdminOrPermission('mapbox-tracking', 'active-trips', 'work-plan'), async (req, res) => {
  try {
    const reps = await db.allAsync(`
      SELECT 
        u.id, 
        u.name, 
        u.username, 
        u.phone, 
        u.current_lat, 
        u.current_lng, 
        u.last_active,
        t.id as active_trip_id,
        t.status as trip_status,
        t.start_time,
        (SELECT speed FROM location_logs WHERE rep_id = u.id ORDER BY id DESC LIMIT 1) as speed,
        (SELECT battery FROM location_logs WHERE rep_id = u.id ORDER BY id DESC LIMIT 1) as battery
      FROM users u
      LEFT JOIN trips t ON t.rep_id = u.id AND t.status IN ('in_progress', 'pending_start')
      WHERE u.role = 'rep'
      ORDER BY u.name ASC
    `);

    res.json({
      success: true,
      reps: reps || []
    });
  } catch (err) {
    console.error('Error fetching live reps:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المناديب النشطين' });
  }
});

// --------------------------------------------------------------------------
// 3. GET /api/tracking/trail/:tripId
// Returns the chronological GPS breadcrumbs, stops, and sales for route replay
// --------------------------------------------------------------------------
router.get('/trail/:tripId', verifyToken, async (req, res) => {
  const { tripId } = req.params;

  try {
    const trip = await db.getAsync(`
      SELECT t.*, u.name as rep_name, u.phone as rep_phone, u.current_lat, u.current_lng, u.last_active
      FROM trips t
      JOIN users u ON u.id = t.rep_id
      WHERE t.id = ?
    `, [tripId]);

    if (!trip) {
      return res.status(404).json({ success: false, message: 'الرحلة غير موجودة' });
    }

    const userPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    const canViewAllTrails = req.user.role === 'admin' || ['mapbox-tracking', 'active-trips', 'work-plan', 'reports'].some(p => userPerms.includes(p));
    if (!canViewAllTrails) {
      const coRep = await db.getAsync('SELECT 1 FROM trip_reps WHERE trip_id = ? AND rep_id = ?', [tripId, req.user.id]);
      if (Number(trip.rep_id) !== Number(req.user.id) && !coRep) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بعرض مسار رحلة لمندوب آخر' });
      }
    }

    // 1. Fetch Store / Headquarters Location (نقطة الخروج من المقر)
    const storeRows = await db.allAsync(`
      SELECT key, value FROM system_settings 
      WHERE key IN ('store_name', 'store_address', 'store_lat', 'store_lng', 'store_phone')
    `);
    const storeMap = {};
    (storeRows || []).forEach(r => { storeMap[r.key] = r.value; });
    const storeObj = {
      name: storeMap.store_name || 'المقر الرئيسي / المخزن العام',
      address: storeMap.store_address || 'القاهرة - المقر الرئيسي',
      phone: storeMap.store_phone || '',
      lat: storeMap.store_lat ? parseFloat(storeMap.store_lat) : 30.0520,
      lng: storeMap.store_lng ? parseFloat(storeMap.store_lng) : 31.3418
    };

    // 2. GPS coordinates trail
    let trail = await db.allAsync(`
      SELECT latitude, longitude, speed, battery, recorded_at
      FROM location_logs
      WHERE trip_id = ?
      ORDER BY id ASC
    `, [tripId]);

    trail = trail || [];

    // Ensure trail starts from Store HQ if empty or 1 point, so the departure route line always shows
    if (trail.length === 0) {
      if (storeObj.lat && storeObj.lng) {
        trail.push({
          latitude: storeObj.lat,
          longitude: storeObj.lng,
          speed: 0,
          battery: 100,
          recorded_at: trip.start_time || trip.created_at
        });
      }
      if (trip.current_lat && trip.current_lng && (trip.current_lat !== storeObj.lat || trip.current_lng !== storeObj.lng)) {
        trail.push({
          latitude: Number(trip.current_lat),
          longitude: Number(trip.current_lng),
          speed: 0,
          battery: 95,
          recorded_at: trip.last_active || new Date().toISOString()
        });
      }
    } else if (trail.length === 1 && storeObj.lat && storeObj.lng) {
      const first = trail[0];
      const distFromStore = getDistanceMeters(storeObj.lat, storeObj.lng, first.latitude, first.longitude);
      if (distFromStore > 50) {
        trail.unshift({
          latitude: storeObj.lat,
          longitude: storeObj.lng,
          speed: 0,
          battery: 100,
          recorded_at: trip.start_time || trip.created_at
        });
      }
    }

    // 3. Customer stops assigned to this trip with location fallback & resolution
    const stops = await db.allAsync(`
      SELECT 
        tc.id as trip_customer_id,
        tc.status as delivery_status,
        c.id as customer_id,
        c.name as customer_name,
        c.business_name,
        c.phone,
        COALESCE(tc.customer_location_address, cl.address, c.address) as address,
        COALESCE(cl.latitude, c.latitude) as latitude,
        COALESCE(cl.longitude, c.longitude) as longitude
      FROM trip_customers tc
      JOIN customers c ON c.id = tc.customer_id
      LEFT JOIN customer_locations cl ON cl.id = tc.customer_location_id
      WHERE tc.trip_id = ?
    `, [tripId]);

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
      return { lat: 30.0444, lng: 31.2357 }; // Default Cairo Center
    };

    const resolvedStops = (stops || []).map(s => {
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

    // 4. Invoices issued during this trip
    const invoices = await db.allAsync(`
      SELECT 
        id, invoice_number, total_amount, payment_status,
        lat_at_sale, lng_at_sale, created_at
      FROM invoices
      WHERE trip_id = ?
      ORDER BY id ASC
    `, [tripId]);

    res.json({
      success: true,
      trip,
      trail: trail,
      stops: resolvedStops,
      invoices: invoices || [],
      store: storeObj
    });
  } catch (err) {
    console.error('Error fetching trip trail:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب مسار الرحلة' });
  }
});

// --------------------------------------------------------------------------

// --------------------------------------------------------------------------
// 4.0 Intelligent Places Search (Internal Customers/Branches + POIs + Google + OSM)
// --------------------------------------------------------------------------
router.get('/places-search', verifyToken, async (req, res) => {
  if (!checkPlacesRateLimit(req.user.id)) {
    return res.status(429).json({ success: false, message: 'تم تجاوز الحد المسموح لطلبات البحث، يرجى الانتظار قليلاً' });
  }
  const query = (req.query.q || '').trim();
  const limit = Math.min(parseInt(req.query.limit, 10) || 6, 12);
  const userLat = parseFloat(req.query.lat) || 30.0444;
  const userLng = parseFloat(req.query.lng) || 31.2357;

  if (!query || query.length < 2) {
    return res.json({ success: true, results: [] });
  }

  const results = [];
  const likeQ = `%${query}%`;

  // 1. Search internal registered customers, customer branches, and supplier warehouses (if user is authenticated)
  if (req.user) {
    try {
      const internalRows = await db.allAsync(`
        SELECT id, name, address, latitude, longitude, 'عميل مسجل' as category
        FROM customers 
        WHERE (name LIKE ? OR business_name LIKE ? OR address LIKE ?) AND latitude IS NOT NULL AND longitude IS NOT NULL
        UNION ALL
        SELECT cl.id, (c.name || ' (فرع ' || cl.name || ')') as name, cl.address, cl.latitude, cl.longitude, 'فرع مسجل' as category
        FROM customer_locations cl
        JOIN customers c ON cl.customer_id = c.id
        WHERE (cl.name LIKE ? OR cl.address LIKE ? OR c.name LIKE ?) AND cl.latitude IS NOT NULL AND cl.longitude IS NOT NULL
        UNION ALL
        SELECT sl.id, (s.name || ' (مستودع ' || sl.name || ')') as name, sl.address, sl.latitude, sl.longitude, 'مستودع مورد' as category
        FROM supplier_locations sl
        JOIN suppliers s ON sl.supplier_id = s.id
        WHERE (sl.name LIKE ? OR sl.address LIKE ? OR s.name LIKE ?) AND sl.latitude IS NOT NULL AND sl.longitude IS NOT NULL
        LIMIT 4
      `, [likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ]);

      (internalRows || []).forEach(r => {
        results.push({
          id: `db-${r.category}-${r.id}`,
          name: r.name,
          fullName: r.address ? `${r.name} - ${r.address}` : r.name,
          lat: Number(r.latitude),
          lng: Number(r.longitude),
          category: r.category,
          isInternal: true
        });
      });
    } catch (err) {
      console.warn('DB places search error:', err.message);
    }
  }

  // 2. Check if Google Places API Key is configured in system settings
  try {
    const googleRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'google_places_api_key'`);
    const googleKey = googleRow && googleRow.value ? googleRow.value.trim() : process.env.GOOGLE_PLACES_API_KEY;

    if (googleKey) {
      const googleUrl = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&location=${userLat},${userLng}&radius=40000&language=ar&key=${googleKey}`;
      const googleData = await fetchExternalJson(googleUrl);
      if (googleData && Array.isArray(googleData.results)) {
        googleData.results.slice(0, 4).forEach(item => {
          const loc = item.geometry?.location;
          if (loc && loc.lat && loc.lng) {
            const duplicate = results.some(r => Math.abs(r.lat - loc.lat) < 0.003 && Math.abs(r.lng - loc.lng) < 0.003);
            if (!duplicate) {
              results.push({
                id: `google-${item.place_id}`,
                name: item.name,
                fullName: item.formatted_address || item.name,
                lat: Number(loc.lat),
                lng: Number(loc.lng),
                category: 'Google نشاط تجاري',
                isGoogle: true
              });
            }
          }
        });
      }
    }
  } catch (err) {
    console.warn('Google Places search error:', err.message);
  }

  // 3. OpenStreetMap Nominatim for Egyptian shops, pharmacies, malls, clinics
  try {
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=eg&accept-language=ar&limit=5`;
    const nomData = await fetchExternalJson(nomUrl, {
      'User-Agent': 'AntigravityApp/1.0 (logistics@system.local)'
    });

    if (Array.isArray(nomData)) {
      nomData.forEach(item => {
        const lat = parseFloat(item.lat);
        const lng = parseFloat(item.lon);
        if (!isNaN(lat) && !isNaN(lng)) {
          const duplicate = results.some(r => Math.abs(r.lat - lat) < 0.003 && Math.abs(r.lng - lng) < 0.003);
          if (!duplicate) {
            let cat = 'محل / نشاط تجاري';
            if (item.type === 'pharmacy') cat = 'صيدلية';
            else if (item.type === 'hospital' || item.type === 'clinic') cat = 'مستشفى / عيادة';
            else if (item.type === 'mall' || item.type === 'supermarket') cat = 'مول / سوبر ماركت';
            else if (item.type === 'mosque') cat = 'مسجد';
            else if (item.class === 'place') cat = 'منطقة / حي';

            results.push({
              id: `nom-${item.place_id}`,
              name: item.display_name.split(',')[0],
              fullName: item.display_name,
              lat,
              lng,
              category: cat,
              isPoi: true
            });
          }
        }
      });
    }
  } catch (err) {
    console.warn('Nominatim POI search error:', err.message);
  }

  res.json({ success: true, results: results.slice(0, limit) });
});

// 4. Configuration: Mapbox Token & Make Webhook URL
// --------------------------------------------------------------------------
router.get('/config', verifyToken, async (req, res) => {
  try {
    const mapboxRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'mapbox_access_token'`);
    const defaultMapboxToken = Buffer.from('cGsuZXlKMUlqb2lZV0p2ZFc5bVlXeHBOeUlzSW1FaU9pSmpiWGM0Wkd0MWEzQXhOVEZvTXpCek4zQjJOWFJ3WnpsaEluMC5qZFhsMUQyLUlFWi10dlI5XzJlRlFR', 'base64').toString('utf8');
    const resolvedMapboxToken = (mapboxRow && mapboxRow.value && mapboxRow.value.trim().startsWith('pk.'))
      ? mapboxRow.value.trim()
      : (process.env.MAPBOX_ACCESS_TOKEN || defaultMapboxToken);

    if (req.user.role !== 'admin') {
      return res.json({
        success: true,
        mapboxToken: resolvedMapboxToken
      });
    }

    const makeRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'make_webhook_url'`);
    const googleRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'google_places_api_key'`);
    const inboundSecret = await resolveOrInitInboundSecret();

    res.json({
      success: true,
      mapboxToken: resolvedMapboxToken,
      makeWebhookUrl: makeRow && makeRow.value ? makeRow.value.trim() : (process.env.MAKE_WEBHOOK_URL || ''),
      googlePlacesKey: googleRow && googleRow.value ? googleRow.value.trim() : (process.env.GOOGLE_PLACES_API_KEY || ''),
      inboundWebhookSecret: inboundSecret
    });
  } catch (err) {
    console.error('Error fetching tracking config:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب الإعدادات' });
  }
});

router.post('/config', verifyToken, requireAdmin, async (req, res) => {
  const { mapboxToken, makeWebhookUrl, googlePlacesKey } = req.body;

  try {
    if (makeWebhookUrl !== undefined && typeof makeWebhookUrl === 'string' && makeWebhookUrl.trim()) {
      const check = await validateSafeOutboundWebhookUrl(makeWebhookUrl);
      if (!check.valid) {
        return res.status(400).json({ success: false, message: check.error });
      }
    }

    if (mapboxToken !== undefined) {
      await db.runAsync(`
        INSERT INTO system_settings (key, value, updated_at) 
        VALUES ('mapbox_access_token', ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
      `, [typeof mapboxToken === 'string' ? mapboxToken.trim() : '']);
    }

    if (makeWebhookUrl !== undefined) {
      await db.runAsync(`
        INSERT INTO system_settings (key, value, updated_at) 
        VALUES ('make_webhook_url', ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
      `, [typeof makeWebhookUrl === 'string' ? makeWebhookUrl.trim() : '']);
    }

    if (googlePlacesKey !== undefined) {
      await db.runAsync(`
        INSERT INTO system_settings (key, value, updated_at) 
        VALUES ('google_places_api_key', ?, CURRENT_TIMESTAMP)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
      `, [typeof googlePlacesKey === 'string' ? googlePlacesKey.trim() : '']);
    }

    res.json({
      success: true,
      message: 'تم حفظ إعدادات Mapbox و Make بنجاح 🚀'
    });
  } catch (err) {
    console.error('Error saving tracking config:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ الإعدادات' });
  }
});

// --------------------------------------------------------------------------
// --------------------------------------------------------------------------
// 4.1 Store / Headquarters & System Customization Settings (Printers, Fonts, Theme)
// --------------------------------------------------------------------------
router.get('/store-settings', verifyToken, async (req, res) => {
  try {
    const rows = await db.allAsync(`
      SELECT key, value FROM system_settings 
      WHERE key IN (
        'store_name', 'store_phone', 'store_address', 'store_lat', 'store_lng', 'store_notes',
        'default_invoice_printer', 'default_barcode_printer', 'print_auto_print', 'print_show_barcode',
        'print_store_header', 'print_receipt_footer', 'system_font', 'system_theme'
      )
    `);

    const map = {};
    (rows || []).forEach(r => { map[r.key] = r.value; });

    const storeObj = {
      name: map.store_name || 'المقر الرئيسي / المخزن العام',
      phone: map.store_phone || '',
      address: map.store_address || '',
      lat: map.store_lat ? parseFloat(map.store_lat) : null,
      lng: map.store_lng ? parseFloat(map.store_lng) : null,
      notes: map.store_notes || '',
      // Printers & System Preferences
      default_invoice_printer: map.default_invoice_printer || 'thermal_80',
      default_barcode_printer: map.default_barcode_printer || '40x30',
      print_auto_print: map.print_auto_print !== undefined ? map.print_auto_print : '1',
      print_show_barcode: map.print_show_barcode !== undefined ? map.print_show_barcode : '1',
      print_store_header: map.print_store_header !== undefined ? String(map.print_store_header) : '1',
  print_receipt_footer: map.print_receipt_footer || 'شكراً لتعاملكم معنا',
      system_font: map.system_font || 'Cairo',
      system_theme: map.system_theme || 'light'
    };

    res.json({
      success: true,
      store: storeObj,
      settings: storeObj
    });
  } catch (err) {
    console.error('Error fetching store settings:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب بيانات المتجر والمقر' });
  }
});

router.post('/store-settings', verifyToken, requireAdminOrPermission('settings'), async (req, res) => {
  const {
    name, phone, address, lat, lng, notes,
    default_invoice_printer, default_barcode_printer,
    print_auto_print, print_show_barcode, print_receipt_footer,
    print_store_header,
    system_font, system_theme
  } = req.body;

  const entries = [
    { key: 'store_name', val: name },
    { key: 'store_phone', val: phone },
    { key: 'store_address', val: address },
    { key: 'store_lat', val: lat !== undefined ? (lat !== null ? String(lat) : '') : undefined },
    { key: 'store_lng', val: lng !== undefined ? (lng !== null ? String(lng) : '') : undefined },
    { key: 'store_notes', val: notes },
    { key: 'default_invoice_printer', val: default_invoice_printer },
    { key: 'default_barcode_printer', val: default_barcode_printer },
    { key: 'print_auto_print', val: print_auto_print != null ? String(print_auto_print) : undefined },
    { key: 'print_show_barcode', val: print_show_barcode != null ? String(print_show_barcode) : undefined },
    { key: 'print_store_header', val: print_store_header != null ? String(print_store_header) : undefined },
    { key: 'print_receipt_footer', val: print_receipt_footer },
    { key: 'system_font', val: system_font },
    { key: 'system_theme', val: system_theme }
  ];

  try {
    for (const item of entries) {
      if (item.val !== undefined) {
        await db.runAsync(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES (?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
        `, [item.key, typeof item.val === 'string' ? item.val.trim() : String(item.val)]);
      }
    }

    res.json({
      success: true,
      message: '✅ تم حفظ بيانات المقر وإعدادات الطباعة والمظهر بنجاح'
    });
  } catch (err) {
    console.error('Error saving store settings:', err);
    res.status(500).json({ success: false, message: 'خطأ في حفظ بيانات المقر والإعدادات' });
  }
});

// --------------------------------------------------------------------------
// 5. POST /api/tracking/send-to-make
// Proxies test pings or real coordinates to the configured Make.com Webhook URL
// --------------------------------------------------------------------------
router.post('/send-to-make', verifyToken, requireAdmin, async (req, res) => {
  const payload = req.body;

  try {
    const makeRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'make_webhook_url'`);
    const webhookUrl = makeRow && makeRow.value ? makeRow.value.trim() : process.env.MAKE_WEBHOOK_URL;

    if (!webhookUrl) {
      return res.status(400).json({
        success: false,
        message: 'رابط Make.com Webhook غير مضبوط في الإعدادات، يرجى إضافته أولاً.'
      });
    }

    const ssrfCheck = await validateSafeOutboundWebhookUrl(webhookUrl);
    if (!ssrfCheck.valid) {
      return res.status(400).json({ success: false, message: ssrfCheck.error });
    }

    const response = await fetch(ssrfCheck.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      body: JSON.stringify(payload)
    });

    res.json({
      success: true,
      status: response.status,
      message: `تم إرسال الإشعار لـ Make بنجاح (HTTP ${response.status})`
    });
  } catch (err) {
    console.error('Error sending to Make webhook:', err);
    res.status(500).json({
      success: false,
      message: 'تعذر الاتصال بـ Make Webhook'
    });
  }
});

// --------------------------------------------------------------------------
// 6. Realistic Cairo/Giza Road Simulation Coordinates for instant live testing
// --------------------------------------------------------------------------
const CAIRO_SIMULATION_ROUTE = [
  { lat: 30.0444, lng: 31.2357, speed: 22, heading: 45, name: 'ميدان التحرير' },
  { lat: 30.0460, lng: 31.2312, speed: 38, heading: 290, name: 'كوبري قصر النيل' },
  { lat: 30.0475, lng: 31.2260, speed: 45, heading: 285, name: 'ميدان الجزيرة - الأوبرا' },
  { lat: 30.0512, lng: 31.2215, speed: 52, heading: 320, name: 'شارع الجبلاية - الزمالك' },
  { lat: 30.0570, lng: 31.2202, speed: 40, heading: 350, name: 'شارع 26 يوليو - الزمالك' },
  { lat: 30.0610, lng: 31.2140, speed: 58, heading: 275, name: 'كوبري 15 مايو المتجه للمهندسين' },
  { lat: 30.0592, lng: 31.2018, speed: 65, heading: 260, name: 'محور 26 يوليو - ميدان لبنان' },
  { lat: 30.0530, lng: 31.2005, speed: 30, heading: 180, name: 'شارع جامعة الدول العربية' },
  { lat: 30.0460, lng: 31.2045, speed: 35, heading: 145, name: 'ميدان مصطفى محمود' },
  { lat: 30.0380, lng: 31.2120, speed: 42, heading: 130, name: 'ميدان الدقي' },
  { lat: 30.0320, lng: 31.2180, speed: 28, heading: 120, name: 'شارع التحرير باتجاه النيل' }
];

router.post('/simulate-step', verifyToken, requireAdmin, async (req, res) => {
  const { stepIndex = 0, repId = 2, tripId = null } = req.body;
  const idx = stepIndex % CAIRO_SIMULATION_ROUTE.length;
  const point = CAIRO_SIMULATION_ROUTE[idx];

  const payload = {
    rep_id: repId,
    trip_id: tripId,
    latitude: point.lat,
    longitude: point.lng,
    speed: point.speed,
    heading: point.heading,
    battery: Math.max(20, 95 - idx * 5),
    timestamp: new Date().toISOString(),
    waypoint_name: point.name,
    step_index: idx,
    total_steps: CAIRO_SIMULATION_ROUTE.length
  };

  // Check if we should forward through Make or directly ingest
  const makeRow = await db.getAsync(`SELECT value FROM system_settings WHERE key = 'make_webhook_url'`);
  const webhookUrl = makeRow && makeRow.value ? makeRow.value.trim() : null;

  if (webhookUrl && req.body.forwardToMake) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (e) {
      console.warn('Simulation forward to Make failed, falling back to direct ingest:', e.message);
    }
  }

  // Ingest locally and broadcast via socket
  req.body = payload;
  return handleLocationIngest(req, res);
});

module.exports = router;

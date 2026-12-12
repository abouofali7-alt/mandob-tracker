const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
require('dotenv').config();

const { db, initDB } = require('./config/db');
const { verifyToken, hydrateUserFromDb, JWT_SECRET, requireAdmin, requireAdminOrPermission } = require('./middleware/auth');
const jwt = require('jsonwebtoken');

const compression = require('compression');
const { securityHeaders } = require('./middleware/security');

const app = express();
const server = http.createServer(app);

// Never advertise the framework.
app.disable('x-powered-by');

// Client IPs arrive through nginx / a Cloudflare tunnel, so trust exactly one proxy hop by
// default (used by the login rate limiter). Set TRUST_PROXY=false when the server is
// exposed directly to the internet.
app.set('trust proxy', process.env.TRUST_PROXY === 'false' ? false : 1);

// Keep-alive timeouts to prevent connection drops through proxies/tunnels
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

const allowedOriginsList = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  : null;

const corsOriginValidator = allowedOriginsList
  ? (origin, callback) => {
      if (!origin || allowedOriginsList.includes(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS policy'), false);
    }
  : true;

// Setup Socket.io with JWT handshake auth & room isolation
const io = new Server(server, {
  cors: {
    origin: corsOriginValidator,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    credentials: true
  }
});

io.use(async (socket, next) => {
  try {
    const authToken = socket.handshake?.auth?.token ||
      (socket.handshake?.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!authToken) {
      return next(new Error('Authentication required'));
    }
    const decoded = jwt.verify(authToken, JWT_SECRET);
    const activeUser = await hydrateUserFromDb(decoded);
    if (!activeUser) {
      return next(new Error('Invalid or inactive session'));
    }
    socket.user = activeUser;
    return next();
  } catch (err) {
    return next(new Error('Authentication failed'));
  }
});

io.on('connection', (socket) => {
  const u = socket.user;
  if (!u) return socket.disconnect(true);
  socket.join(`user:${u.id}`);
  if (u.role === 'admin') {
    socket.join('role:admin');
    socket.join('tracking:viewers');
  } else {
    const perms = Array.isArray(u.permissions) ? u.permissions : [];
    for (const p of perms) {
      socket.join(`perm:${p}`);
    }
    if (perms.includes('mapbox-tracking') || perms.includes('active-trips') || perms.includes('work-plan')) {
      socket.join('tracking:viewers');
    }
  }
});

// Make io accessible in express routes
app.set('io', io);

// Middleware
app.use(securityHeaders);
app.use(cors({ origin: corsOriginValidator, credentials: true }));
app.use(compression());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Mount Routes
app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/products', require('./routes/product.routes'));
app.use('/api/customers', require('./routes/customer.routes'));
app.use('/api/users', require('./routes/user.routes'));
app.use('/api/trips', require('./routes/trip.routes'));
app.use('/api/invoices', require('./routes/invoice.routes'));
app.use('/api/tracking', require('./routes/makeTracking.routes'));
app.use('/api/suppliers', require('./routes/supplier.routes'));
app.use('/api/purchases', require('./routes/purchase.routes'));
app.use('/api/reports', require('./routes/report.routes'));
app.use('/api/discounts', require('./routes/discount.routes'));
app.use('/api/returns', require('./routes/return.routes'));
app.use('/api/categories', require('./routes/category.routes'));
app.use('/api/warehouse', require('./routes/warehouse.routes'));
app.use('/api/partners', require('./routes/partner.routes'));
app.use('/api/action-requests', require('./routes/actionRequest.routes'));
app.use('/api/purchase-returns', require('./routes/purchaseReturn.routes'));
app.use('/api/employees', require('./routes/employee.routes'));
app.use('/api/attendance', require('./routes/attendance.routes'));
app.use('/api/expenses', require('./routes/expense.routes'));
app.use('/api/offers', require('./routes/offer.routes'));
app.use('/api/notifications', require('./routes/notification.routes'));
app.use('/api/system', require('./routes/system.routes'));
app.use('/api/promotions', require('./routes/promotion.routes'));

// Status Change Logs Endpoint (Customer, Supplier, Product)
app.get('/api/status-logs/:entityType/:id', verifyToken, requireAdminOrPermission('customers', 'suppliers', 'products', 'reports'), async (req, res) => {
  try {
    const { entityType, id } = req.params;
    const logs = await db.allAsync(
      `SELECT * FROM status_change_logs 
       WHERE entity_type = ? AND entity_id = ? 
       ORDER BY id DESC LIMIT 50`,
      [entityType, id]
    );
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب سجل تغيير الحالة' });
  }
});

// Liveness/readiness probe for uptime monitors. Public, but exposes no configuration.
app.get('/api/health', async (req, res) => {
  const startedAt = Date.now();
  try {
    const row = await db.getAsync('SELECT 1 AS ok');
    return res.json({
      success: true,
      status: row && row.ok === 1 ? 'ok' : 'degraded',
      database: db.isTurso ? 'turso' : 'local_sqlite',
      uptime_seconds: Math.round(process.uptime()),
      latency_ms: Date.now() - startedAt
    });
  } catch (err) {
    return res.status(503).json({ success: false, status: 'degraded', message: 'قاعدة البيانات غير متاحة' });
  }
});

// System & Database Health Status Endpoint
app.get('/api/system-status', (req, res) => {
  res.json({
    success: true,
    isTurso: Boolean(db.isTurso),
    databaseType: db.isTurso ? 'turso_cloud' : 'local_sqlite',
    databaseLabel: db.isTurso ? 'قاعدة بيانات سحابية دائمة (Turso LibSQL)' : 'قاعدة بيانات محلية مؤقتة (Local SQLite)',
    tursoUrlConfigured: Boolean(process.env.TURSO_DATABASE_URL),
    tursoTokenConfigured: Boolean(process.env.TURSO_AUTH_TOKEN),
    isPersistent: Boolean(db.isTurso),
    renderWarning: !db.isTurso
      ? 'تحذير: السيرفر يعمل على قاعدة بيانات محلية مؤقتة. إذا كان هذا السيرفر يعمل على Render، فسيتم مسح البيانات عند نوم السيرفر لعدم ربط سحابة Turso بعد.'
      : 'ممتاز: السيرفر متصل بقاعدة بيانات سحابية دائمة (Turso)، وبياناتك محفوظة بالكامل ولن تُمسح حتى لو نام سيرفر Render.'
  });
});

// Overview Stats Endpoint (Admin)
app.get('/api/stats', verifyToken, requireAdmin, async (req, res) => {
  try {
    const totalProducts = await db.getAsync('SELECT COUNT(*) as count FROM products');
    const lowStock = await db.getAsync('SELECT COUNT(*) as count FROM products WHERE stock_quantity <= 10');
    const totalCustomers = await db.getAsync('SELECT COUNT(*) as count FROM customers');
    const activeTrips = await db.getAsync(`SELECT COUNT(*) as count FROM trips WHERE status = 'in_progress'`);
    const totalReps = await db.getAsync(`SELECT COUNT(*) as count FROM users WHERE role = 'rep'`);
    
    // Today's total sales
    const todaySales = await db.getAsync(`
      SELECT COALESCE(SUM(total_amount), 0) as total, COUNT(*) as count 
      FROM invoices 
      WHERE DATE(created_at) = DATE('now', 'localtime')
    `);

    res.json({
      success: true,
      stats: {
        productsCount: totalProducts.count,
        lowStockCount: lowStock.count,
        customersCount: totalCustomers.count,
        activeTripsCount: activeTrips.count,
        repsCount: totalReps.count,
        todaySalesTotal: todaySales.total,
        todayInvoicesCount: todaySales.count
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'خطأ في جلب الإحصائيات العامة' });
  }
});

// Serve frontend build with no-cache on HTML to prevent browser caching stale JS bundles!
const clientDistPath = path.join(__dirname, '..', '..', 'client', 'dist');

app.use(express.static(clientDistPath, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else if (filePath.includes('assets')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  if (req.path.startsWith('/assets/') || /\.(js|css|map|png|jpg|jpeg|svg|ico|woff2?|json)$/i.test(req.path)) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(clientDistPath, 'index.html'));
});

// Express JSON / Payload size error handler
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(413).json({
      success: false,
      message: 'حجم البيانات أو الصورة المرفقة كبير جداً (الحد الأقصى 50 ميجابايت)'
    });
  }
  if (err && err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ success: false, message: 'صيغة البيانات المرسلة غير صالحة' });
  }
  next(err);
});

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await initDB();

    // Official holidays: import the announced list once per year. The flag in system_settings
    // keeps manual deletions intact (a restart will not re-add what was removed on purpose).
    try {
      const { buildYearHolidays, importHolidaysForYear } = require('./utils/egyptHolidays');
      const currentYear = new Date().getFullYear();
      const built = buildYearHolidays(currentYear);
      if (built.complete) {
        const flagKey = `holidays_imported_${currentYear}`;
        const already = await db.getAsync('SELECT value FROM system_settings WHERE key = ?', [flagKey]);
        if (!already) {
          const result = await importHolidaysForYear(db, currentYear);
          await db.runAsync('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
            flagKey,
            String(result.inserted)
          ]);
          console.log(`Official holidays ${currentYear}: imported ${result.inserted}/${result.total}`);
        }
      }
    } catch (err) {
      console.error('Holiday auto-import failed:', err.message);
    }

    // Evening reminder: the manager decides about tomorrow's candidate (official holiday or
    // Friday) at the end of the day, so employees learn before that day starts.
    try {
      const { tomorrowCandidates } = require('./utils/workday');
      const { getCairoTimeData } = require('./utils/shiftTime');
      const reminded = new Set();

      const remindTomorrow = async () => {
        try {
          const time = getCairoTimeData();
          if (Number(time.timeStr.slice(0, 2)) < 20) return; // only after the working day ends
          const pending = await tomorrowCandidates(db);
          if (!pending.length) return;
          const key = pending[0].date;
          if (reminded.has(key)) return;
          reminded.add(key);
          if (io) {
            io.to('role:admin').emit('workday-decision-needed', {
              date: key,
              candidates: pending
            });
          }
          console.log(`Workday decision needed for ${key}`);
        } catch (err) {
          // a reminder must never take the server down
        }
      };

      const reminderTimer = setInterval(remindTomorrow, 30 * 60 * 1000);
      if (typeof reminderTimer.unref === 'function') reminderTimer.unref();
      remindTomorrow();
    } catch (err) {
      console.error('Workday reminder setup failed:', err.message);
    }

    // Absence automation is opt-in: enabling it on an existing database would immediately
    // deduct every past day that has no attendance record. Review a manual scan first.
    if (process.env.ABSENCE_AUTO_SCAN === 'true') {
      const { scanAbsences } = require('./utils/absence');
      scanAbsences(db).catch((err) => console.error('Absence scan failed:', err.message));
      const absenceTimer = setInterval(() => {
        scanAbsences(db).catch(() => {});
      }, 6 * 60 * 60 * 1000);
      if (typeof absenceTimer.unref === 'function') absenceTimer.unref();
    }
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 السيرفر يعمل الآن بنجاح على: http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('فشل في تشغيل السيرفر:', err);
  }
}

// Only listen when this file is executed directly. Tests import the module and listen on an
// ephemeral port themselves, so requiring it must not open a socket.
if (require.main === module) {
  startServer();
}

module.exports = { app, server, io, startServer };

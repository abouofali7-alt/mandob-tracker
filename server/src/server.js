const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const { db, initDB } = require('./config/db');
const { setupTrackingSocket } = require('./sockets/tracking.socket');
const { verifyToken } = require('./middleware/auth');

const app = express();
const server = http.createServer(app);

// Setup Socket.io
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE']
  }
});

// Make io accessible in express routes
app.set('io', io);

// Middleware
app.use(cors());
app.use(express.json());

// Setup Real-time Sockets
setupTrackingSocket(io);

// Mount Routes
app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/products', require('./routes/product.routes'));
app.use('/api/customers', require('./routes/customer.routes'));
app.use('/api/users', require('./routes/user.routes'));
app.use('/api/trips', require('./routes/trip.routes'));
app.use('/api/invoices', require('./routes/invoice.routes'));
app.use('/api/tracking', require('./routes/tracking.routes'));
app.use('/api/settings', require('./routes/settings.routes'));

// Overview Stats Endpoint (Admin)
app.get('/api/stats', verifyToken, async (req, res) => {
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
    }
  }
}));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(clientDistPath, 'index.html'));
});

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await initDB();
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 السيرفر يعمل الآن بنجاح على: http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('فشل في تشغيل السيرفر:', err);
  }
}

startServer();

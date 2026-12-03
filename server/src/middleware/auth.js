const jwt = require('jsonwebtoken');

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  console.warn('⚠️ تحذير أمني: متغير البيئة JWT_SECRET غير مضبوط في وضع الإنتاج! يُرجى إضافته في إعدادات Render.');
}

const JWT_SECRET = process.env.JWT_SECRET || 'mandob_super_secret_jwt_key_2026';

function verifyToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    return res.status(401).json({ success: false, message: 'مطلوب تسجيل الدخول (التوكن غير موجود)' });
  }

  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'جلسة الدخول منتهية أو غير صالحة' });
  }
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') {
    return next();
  }
  return res.status(403).json({ success: false, message: 'غير مصرح لك بالوصول (خاص بالمدير فقط)' });
}

async function requireAdminOrActionToken(req, res, next) {
  if (req.user && req.user.role === 'admin') {
    return next();
  }

  const actionToken = req.headers['x-action-token'] || req.body?.action_token || req.query?.action_token;
  if (actionToken) {
    try {
      const { db } = require('../config/db');
      const reqRecord = await db.getAsync(
        `SELECT * FROM manager_action_requests 
         WHERE token = ? AND user_id = ? AND status = 'approved'
         AND datetime(resolved_at, '+30 minutes') >= datetime('now')`,
        [actionToken, req.user.id]
      );
      if (reqRecord) {
        req.actionRequest = reqRecord;
        return next();
      }
    } catch (e) {
      console.error('Error validating action token:', e);
    }
  }

  return res.status(403).json({
    success: false,
    require_manager_approval: true,
    requires_manager_approval: true,
    message: 'يتطلب هذا الإجراء (التعديل أو الحذف) موافقة مسبقة من المدير العام.'
  });
}

module.exports = {
  requireAdminOrActionToken,
  JWT_SECRET,
  verifyToken,
  requireAdmin
};

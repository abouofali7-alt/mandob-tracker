const jwt = require('jsonwebtoken');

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

module.exports = {
  JWT_SECRET,
  verifyToken,
  requireAdmin
};

const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const KNOWN_WEAK_SECRETS = new Set([
  'mandob_super_secret_jwt_key_2026',
  'mandob_production_secret_key_change_me',
  'change_me',
  'secret',
  'jwt_secret'
]);

function resolveJwtSecret() {
  const configured = process.env.JWT_SECRET ? process.env.JWT_SECRET.trim() : '';
  if (configured) {
    if (KNOWN_WEAK_SECRETS.has(configured) || configured.length < 24) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('SECURITY FATAL: JWT_SECRET uses a weak or placeholder value in production.');
      }
      console.warn('⚠️ تحذير أمني: JWT_SECRET ضعيف أو افتراضي في بيئة التطوير.');
    }
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SECURITY FATAL: JWT_SECRET environment variable must be set when NODE_ENV=production.');
  }

  console.warn('⚠️ JWT_SECRET غير مضبوط في بيئة التطوير — سيتم استخدام مفتاح مؤقت عشوائي لهذه الجلسة فقط.');
  return crypto.randomBytes(32).toString('hex');
}

const JWT_SECRET = resolveJwtSecret();

function parsePermissions(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function hydrateUserFromDb(decoded) {
  const { db } = require('../config/db');
  const dbUser = await db.getAsync(
    `SELECT id, name, username, role, phone, status, permissions, sales_department, employee_id,
            COALESCE(token_version, 1) AS token_version
     FROM users WHERE id = ?`,
    [decoded.id]
  );

  if (!dbUser || dbUser.status !== 'active') {
    return null;
  }

  // Invalidate tokens signed before password/role/permission/logout version bump
  if (decoded.tv === undefined || Number(decoded.tv) !== Number(dbUser.token_version)) {
    return null;
  }

  return {
    id: dbUser.id,
    name: dbUser.name,
    username: dbUser.username,
    role: dbUser.role,
    phone: dbUser.phone,
    permissions: parsePermissions(dbUser.permissions),
    sales_department: dbUser.sales_department || null,
    employee_id: dbUser.employee_id || null,
    token_version: Number(dbUser.token_version || 1)
  };
}

async function verifyToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    return res.status(401).json({ success: false, message: 'مطلوب تسجيل الدخول (التوكن غير موجود)' });
  }

  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
  if (!token) {
    return res.status(401).json({ success: false, message: 'مطلوب تسجيل الدخول (التوكن غير موجود)' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const activeUser = await hydrateUserFromDb(decoded);
    if (!activeUser) {
      return res.status(401).json({ success: false, message: 'الجلسة غير صالحة أو تم تعطيل/تحديث الحساب، يرجى تسجيل الدخول مجدداً' });
    }
    req.user = activeUser;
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

function requireAdminOrPermission(...allowedPermissions) {
  return function permissionMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'مطلوب تسجيل الدخول' });
    }
    if (req.user.role === 'admin') {
      return next();
    }
    const userPerms = Array.isArray(req.user.permissions) ? req.user.permissions : [];
    if (allowedPermissions.some((perm) => userPerms.includes(perm))) {
      return next();
    }
    return res.status(403).json({ success: false, message: 'ليس لديك صلاحية للوصول إلى هذا القسم أو تنفيذ هذا الإجراء' });
  };
}

function requireRoles(...allowedRoles) {
  return function rolesMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'مطلوب تسجيل الدخول' });
    }
    if (req.user.role === 'admin' || allowedRoles.includes(req.user.role)) {
      return next();
    }
    return res.status(403).json({ success: false, message: 'غير مصرح لدورك الوظيفي بهذا الإجراء' });
  };
}

function requireScopedActionToken(options = {}) {
  const {
    actionTypes = ['add', 'create', 'edit', 'delete'],
    resourceNames = null,
    idParam = 'id'
  } = options;

  return async function actionTokenMiddleware(req, res, next) {
    if (req.user && req.user.role === 'admin') {
      return next();
    }

    const actionToken = req.headers['x-action-token'] || req.body?.action_token || req.query?.action_token;
    if (actionToken && typeof actionToken === 'string') {
      try {
        const { db } = require('../config/db');
        const reqRecord = await db.getAsync(
          `SELECT * FROM manager_action_requests
           WHERE token = ? AND user_id = ? AND status = 'approved' AND consumed_at IS NULL
             AND datetime(resolved_at, '+30 minutes') >= datetime('now')`,
          [actionToken.trim(), req.user.id]
        );

        if (reqRecord) {
          const validActionType = !actionTypes || actionTypes.includes(reqRecord.action_type);
          const validResourceName = !resourceNames || resourceNames.includes(reqRecord.resource_name);
          const targetParamId = idParam && req.params && req.params[idParam] !== undefined ? String(req.params[idParam]) : null;
          const recordResId = reqRecord.resource_id !== null && reqRecord.resource_id !== undefined ? String(reqRecord.resource_id).trim() : '';
          const validResourceId = !targetParamId || !recordResId || recordResId === targetParamId;

          if (validActionType && validResourceName && validResourceId) {
            const consumed = await db.runAsync(
              `UPDATE manager_action_requests
               SET status = 'used', consumed_at = CURRENT_TIMESTAMP
               WHERE id = ? AND status = 'approved' AND consumed_at IS NULL`,
              [reqRecord.id]
            );
            if ((consumed?.changes || 0) === 1) {
              req.actionRequest = reqRecord;
              return next();
            }
          }
        }
      } catch (e) {
        console.error('Error validating action token:', e);
      }
    }

    return res.status(403).json({
      success: false,
      require_manager_approval: true,
      requires_manager_approval: true,
      message: 'يتطلب هذا الإجراء (التعديل أو الحذف) موافقة مسبقة سارية وصالحة من المدير العام لهذا العنصر.'
    });
  };
}

const requireAdminOrActionToken = requireScopedActionToken();

module.exports = {
  JWT_SECRET,
  verifyToken,
  hydrateUserFromDb,
  parsePermissions,
  requireAdmin,
  requireAdminOrPermission,
  requireRoles,
  requireScopedActionToken,
  requireAdminOrActionToken
};

/**
 * Shared security middleware: response hardening headers and lightweight in-memory
 * rate limiting for authentication endpoints.
 *
 * NOTE: the limiters keep their counters in process memory. That is sufficient for the
 * single-instance deployments this project targets; running several instances behind a
 * load balancer would need a shared store (Redis / Turso) instead.
 */

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Adds conservative security headers. A strict Content-Security-Policy is deliberately
 * not set here because the UI loads Mapbox GL, Google Fonts, Leaflet CSS and inline
 * print templates from several origins; adding a CSP without auditing all of them would
 * break the app.
 */
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()'
  );
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  return next();
}

/**
 * Builds an Express middleware that blocks a key after `max` attempts inside `windowMs`.
 * On success, handlers may call `req.rateLimit.reset()` to clear the counter.
 */
function createRateLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  max = 10,
  keyPrefix = 'rl',
  message,
  keyGenerator
} = {}) {
  const buckets = new Map();

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (now - bucket.firstAt >= windowMs) buckets.delete(key);
    }
  }, Math.min(windowMs, 60 * 1000));
  if (typeof sweep.unref === 'function') sweep.unref();

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    const rawKey = keyGenerator ? keyGenerator(req) : (req.ip || 'unknown');
    const key = `${keyPrefix}:${rawKey}`;

    let bucket = buckets.get(key);
    if (!bucket || now - bucket.firstAt >= windowMs) {
      bucket = { count: 0, firstAt: now };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    if (bucket.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.firstAt + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        rate_limited: true,
        retry_after_seconds: retryAfterSeconds,
        message: message || 'تم تجاوز عدد المحاولات المسموح بها. يرجى المحاولة بعد قليل.'
      });
    }

    req.rateLimit = {
      key,
      reset() {
        buckets.delete(key);
      }
    };
    return next();
  };
}

// Limits are configurable so the owner can tighten or relax them without a code change.
const LOGIN_WINDOW_MINUTES = Math.max(1, Number(process.env.LOGIN_WINDOW_MINUTES) || 15);
const LOGIN_ACCOUNT_MAX_ATTEMPTS = Math.max(1, Number(process.env.LOGIN_MAX_ATTEMPTS) || 20);
const LOGIN_IP_MAX_ATTEMPTS = Math.max(1, Number(process.env.LOGIN_IP_MAX_ATTEMPTS) || 100);
const LOGIN_WINDOW_MS = LOGIN_WINDOW_MINUTES * 60 * 1000;

// Broad per-host guard against password spraying from a single machine.
const loginIpHitLimiter = createRateLimiter({
  windowMs: LOGIN_WINDOW_MS,
  max: LOGIN_IP_MAX_ATTEMPTS,
  keyPrefix: 'login-ip',
  message: `محاولات دخول كثيرة من نفس الجهاز. يرجى الانتظار ${LOGIN_WINDOW_MINUTES} دقيقة قبل المحاولة مرة أخرى.`
});

// Per-account guard that works even when the source IP cannot be trusted.
const loginAccountLimiter = createRateLimiter({
  windowMs: LOGIN_WINDOW_MS,
  max: LOGIN_ACCOUNT_MAX_ATTEMPTS,
  keyPrefix: 'login-account',
  keyGenerator: (req) => {
    const username = typeof req.body?.username === 'string'
      ? req.body.username.trim().toLowerCase().slice(0, 64)
      : '';
    return username || 'unknown';
  },
  message: `تم تجاوز عدد محاولات تسجيل الدخول المسموح بها (${LOGIN_ACCOUNT_MAX_ATTEMPTS} محاولة). يرجى المحاولة بعد ${LOGIN_WINDOW_MINUTES} دقيقة.`
});

// Forgetting a password must not become a way to spam the admin team.
const forgotPasswordLimiter = createRateLimiter({
  windowMs: LOGIN_WINDOW_MS,
  max: 5,
  keyPrefix: 'forgot-password',
  message: 'تم إرسال طلبات كثيرة من نفس الجهاز. يرجى المحاولة بعد قليل.'
});

module.exports = {
  securityHeaders,
  createRateLimiter,
  loginIpHitLimiter,
  loginAccountLimiter,
  forgotPasswordLimiter,
  LOGIN_ACCOUNT_MAX_ATTEMPTS,
  LOGIN_WINDOW_MINUTES
};

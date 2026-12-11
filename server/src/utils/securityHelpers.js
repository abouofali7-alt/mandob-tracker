const net = require('net');
const dns = require('dns').promises;

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB decoded limit
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024; // 8 MB decoded limit

const RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;
const SAFE_ATTACHMENT_DATA_URL_RE = /^data:(image\/(png|jpeg|jpg|webp|gif)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Validates that an uploaded image string is a bounded raster data URI (no SVG/HTML/JS)
 * or an http(s)/relative safe path if already stored as a URL.
 */
function isValidRasterImageDataUrl(value, { allowEmpty = true, maxBytes = MAX_IMAGE_BYTES } = {}) {
  if (value === null || value === undefined || value === '') return allowEmpty;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return allowEmpty;

  const match = trimmed.match(RASTER_DATA_URL_RE);
  if (!match) return false;
  const b64 = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((b64.length * 3) / 4);
  return approxBytes > 0 && approxBytes <= maxBytes;
}

/**
 * Validates an attachment URI/data-URL field (http/https URL, safe raster/PDF base64 data URI).
 * Rejects data:image/svg+xml, data:text/html, javascript:, and oversized payloads.
 */
function isValidAttachmentUri(value, { allowEmpty = true, maxBytes = MAX_ATTACHMENT_BYTES } = {}) {
  if (value === null || value === undefined || value === '') return allowEmpty;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return allowEmpty;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  const match = trimmed.match(SAFE_ATTACHMENT_DATA_URL_RE);
  if (!match) return false;
  const b64 = match[3].replace(/\s+/g, '');
  const approxBytes = Math.floor((b64.length * 3) / 4);
  return approxBytes > 0 && approxBytes <= maxBytes;
}

/**
 * Parses a finite numeric value; returns fallback/null if invalid.
 */
function toFiniteNumber(val, fallback = null) {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Returns true for finite numbers >= 0.
 */
function isNonNegativeNumber(val) {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0;
}

/**
 * Returns true for finite integers > 0.
 */
function isPositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0;
}

function isPrivateOrReservedIp(ip) {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (net.isIPv6(clean)) {
    const low = clean.toLowerCase();
    if (low === '::1' || low === '::') return true;
    if (low.startsWith('fc') || low.startsWith('fd')) return true; // ULA
    if (low.startsWith('fe8') || low.startsWith('fe9') || low.startsWith('fea') || low.startsWith('feb')) return true; // link-local
    return false;
  }
  return true;
}

/**
 * Validates outbound webhook URLs against SSRF (HTTPS only, non-private host/DNS).
 */
async function validateSafeOutboundWebhookUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, error: 'رابط الـ Webhook غير صالح' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'تنسيق رابط الـ Webhook غير صحيح' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'يُسمح فقط بروابط HTTPS الخارجية للـ Webhook' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'غير مسموح بتضمين بيانات اعتماد داخل رابط الـ Webhook' };
  }

  const hostname = (parsed.hostname || '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { valid: false, error: 'لا يمكن توجيه الـ Webhook لعناوين الشبكة الداخلية' };
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { valid: false, error: 'لا يمكن توجيه الـ Webhook لعنوان IP داخلي أو محجوز' };
    }
    return { valid: true, url: parsed.toString() };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0 || records.some(r => isPrivateOrReservedIp(r.address))) {
      return { valid: false, error: 'عنوان النطاق يوجه إلى IP داخلي أو غير مسموح به' };
    }
  } catch {
    return { valid: false, error: 'تعذر التحقق من نطاق رابط الـ Webhook (DNS)' };
  }

  return { valid: true, url: parsed.toString() };
}

/**
 * Returns a message that is safe to send to the client.
 * Explicit 4xx messages are validation messages written for the user, so they pass through;
 * anything else (database, driver, unexpected errors) becomes a generic text so schema and
 * query details never leak into an HTTP response.
 */
function safeErrorMessage(err, fallback = 'حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى') {
  const status = Number(err?.status || err?.statusCode || 500);
  const raw = err && typeof err.message === 'string' ? err.message.trim() : '';
  if (status >= 400 && status < 500 && raw) return raw;
  return fallback;
}

module.exports = {
  isValidRasterImageDataUrl,
  isValidAttachmentUri,
  toFiniteNumber,
  isNonNegativeNumber,
  isPositiveInt,
  validateSafeOutboundWebhookUrl,
  safeErrorMessage
};

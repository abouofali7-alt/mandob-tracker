/**
 * Escapes HTML special characters to prevent DOM/document.write XSS
 * when interpolating dynamic database or user values into print/popup templates.
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}

/**
 * Sanitizes CSV cells against Spreadsheet Formula Injection (=, +, -, @, \t, \r)
 * and safely quotes CSV content.
 */
export function csvSafeCell(value) {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[\s\t\r]*[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Safely encodes an HTTPS/HTTP image or relative path or safe raster data URI for <img src>.
 * Blocks javascript:/data:text/html and other active URIs.
 */
export function sanitizeImageSrc(value) {
  if (!value) return '';
  const trimmed = String(value).trim();
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return escapeHtml(trimmed);
  }
  return '';
}

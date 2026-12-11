const { db } = require('../config/db');

const KEY_HEADER = 'idempotency-key';
const MAX_KEY_LENGTH = 200;
const MIN_KEY_LENGTH = 8;
// Keys older than this are pruned opportunistically; a retry never happens days later.
const RETENTION_HOURS = 24;

function extractKey(req) {
  const header = req.headers[KEY_HEADER];
  const fromBody = req.body && typeof req.body.idempotency_key === 'string' ? req.body.idempotency_key : '';
  const key = typeof header === 'string' && header.trim() ? header.trim() : fromBody.trim();
  return key;
}

async function pruneOldKeys() {
  try {
    await db.runAsync(
      `DELETE FROM idempotency_keys WHERE created_at < datetime('now', ?)`,
      [`-${RETENTION_HOURS} hours`]
    );
  } catch (_) {
    // Purely opportunistic cleanup, never block a request on it.
  }
}

/**
 * Makes a money-moving POST safe to retry.
 *
 * The client sends an `Idempotency-Key`. The first request records the key and, on success,
 * the exact response body. Any later request with the same key replays that stored response
 * instead of running the handler again, so a lost response can never create a second invoice.
 *
 * A key that is still in progress (the first request has not finished) answers 409, which
 * tells the client "a duplicate is being processed" rather than creating another document.
 */
function idempotent() {
  return async function idempotencyMiddleware(req, res, next) {
    const key = extractKey(req);

    // No key: behave exactly as before (older clients keep working).
    if (!key) return next();

    if (key.length < MIN_KEY_LENGTH || key.length > MAX_KEY_LENGTH || !/^[A-Za-z0-9:_\-\.]+$/.test(key)) {
      return res.status(400).json({
        success: false,
        invalid_idempotency_key: true,
        message: 'مفتاح الطلب غير صالح (Idempotency-Key).'
      });
    }

    try {
      const existing = await db.getAsync(
        'SELECT key, user_id, status, status_code, response_json FROM idempotency_keys WHERE key = ?',
        [key]
      );

      if (existing) {
        if (existing.user_id !== req.user.id) {
          // Never leak another user's response for a colliding key.
          return res.status(409).json({
            success: false,
            duplicate_request: true,
            message: 'هذا المفتاح مستخدم بالفعل لطلب آخر.'
          });
        }
        if (existing.status === 'completed' && existing.response_json) {
          res.setHeader('Idempotent-Replay', 'true');
          let body;
          try {
            body = JSON.parse(existing.response_json);
          } catch (_) {
            body = { success: true, replayed: true };
          }
          return res.status(Number(existing.status_code) || 200).json(body);
        }
        return res.status(409).json({
          success: false,
          duplicate_request: true,
          message: 'طلب مطابق لهذا المفتاح قيد التنفيذ بالفعل. انتظر لحظة ثم حدّث الصفحة للتأكد قبل إعادة المحاولة.'
        });
      }

      await db.runAsync(
        `INSERT INTO idempotency_keys (key, user_id, endpoint, status, created_at)
         VALUES (?, ?, ?, 'in_progress', CURRENT_TIMESTAMP)`,
        [key, req.user.id, req.originalUrl || req.url || '']
      );

      // Record the outcome of the handler without changing its behaviour.
      const originalJson = res.json.bind(res);
      res.json = function patchedJson(body) {
        const statusCode = res.statusCode || 200;
        if (statusCode >= 500) {
          // Server error: drop the key so the client may genuinely retry later.
          db.runAsync('DELETE FROM idempotency_keys WHERE key = ?', [key]).catch(() => {});
        } else {
          let serialized;
          try {
            serialized = JSON.stringify(body);
          } catch (_) {
            serialized = '{"success":true}';
          }
          db.runAsync(
            `UPDATE idempotency_keys
             SET status = 'completed', status_code = ?, response_json = ?, created_at = CURRENT_TIMESTAMP
             WHERE key = ?`,
            [statusCode, serialized, key]
          ).catch(() => {});
        }
        return originalJson(body);
      };

      pruneOldKeys();
      return next();
    } catch (err) {
      // Never block a sale because the bookkeeping table misbehaved.
      console.error('Idempotency middleware warning:', err.message);
      return next();
    }
  };
}

module.exports = { idempotent };

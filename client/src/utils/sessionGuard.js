/**
 * Idle-session guard.
 *
 * The JWT lives in localStorage for 30 days, so without this anyone who opens the installed
 * app on the same device lands directly inside the previous account. The guard records the
 * last real interaction and forces a fresh login when it is older than the limit, both while
 * the app stays open and when it is reopened later.
 *
 * Configure with VITE_IDLE_TIMEOUT_MINUTES (default 30).
 */

const ACTIVITY_KEY = 'session_last_activity_at';
const MINUTE = 60 * 1000;

export const IDLE_TIMEOUT_MINUTES = (() => {
  const configured = Number(import.meta?.env?.VITE_IDLE_TIMEOUT_MINUTES);
  return Number.isFinite(configured) && configured > 0 ? configured : 30;
})();

export const IDLE_TIMEOUT_MS = IDLE_TIMEOUT_MINUTES * MINUTE;

// Only persist occasionally; mousemove fires hundreds of times per minute.
const WRITE_THROTTLE_MS = 15 * 1000;
let lastWriteAt = 0;

function store() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function touchActivity(now = Date.now()) {
  if (now - lastWriteAt < WRITE_THROTTLE_MS) return false;
  lastWriteAt = now;
  const storage = store();
  if (!storage) return false;
  try {
    storage.setItem(ACTIVITY_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

export function lastActivityAt() {
  const storage = store();
  if (!storage) return 0;
  try {
    return Number(storage.getItem(ACTIVITY_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * A session with no recorded activity is treated as active (fresh install / old versions),
 * so the guard can never lock someone out immediately after deploying it.
 */
export function isSessionExpired(now = Date.now()) {
  const last = lastActivityAt();
  if (!last) return false;
  return now - last > IDLE_TIMEOUT_MS;
}

export function markSessionStart(now = Date.now()) {
  lastWriteAt = 0;
  touchActivity(now);
}

export function clearSessionActivity() {
  lastWriteAt = 0;
  const storage = store();
  if (!storage) return;
  try {
    storage.removeItem(ACTIVITY_KEY);
  } catch {
    // ignore
  }
}

export const __testing = { ACTIVITY_KEY, WRITE_THROTTLE_MS };

/**
 * Store-and-forward queue for sales invoices created while the device has no connection.
 *
 * A rep in a dead zone cannot reach the API, so the payload is kept locally and retried when
 * the network returns. Every queued item carries the same Idempotency-Key the API layer
 * generated, so a retry that the server already processed is replayed instead of creating a
 * second invoice.
 */

const STORAGE_KEY = 'offline_invoice_queue_v1';
const MAX_ITEMS = 50;
const MAX_ATTEMPTS = 5;

function storage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch {
    // Storage can be blocked (private mode); the queue simply will not persist.
  }
  return null;
}

function readToken() {
  try {
    return globalThis.localStorage ? globalThis.localStorage.getItem('token') || '' : '';
  } catch {
    return '';
  }
}

export function currentUserSuffix() {
  const token = readToken();
  return token ? token.slice(-10) : 'guest';
}

function readAll() {
  const store = storage();
  if (!store) return [];
  try {
    const parsed = JSON.parse(store.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items) {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // Quota exceeded: drop the oldest entries so the newest sale is still kept.
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, Math.max(1, MAX_ITEMS - 10))));
    } catch {
      // give up silently
    }
  }
}

const listeners = new Set();

export function subscribeQueue(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // a broken listener must not break the queue
    }
  });
}

export function listQueue(owner = currentUserSuffix()) {
  return readAll().filter((item) => item.owner === owner);
}

export function queueCount(owner = currentUserSuffix()) {
  return listQueue(owner).length;
}

export function failedCount(owner = currentUserSuffix()) {
  return listQueue(owner).filter((item) => item.status === 'failed').length;
}

export function enqueueInvoice({ endpoint, body, idempotencyKey }) {
  const owner = currentUserSuffix();
  const items = readAll();

  // Same key = the same logical sale; never queue it twice.
  if (items.some((item) => item.idempotencyKey === idempotencyKey)) {
    return false;
  }

  items.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    owner,
    endpoint,
    body,
    idempotencyKey,
    status: 'pending',
    attempts: 0,
    lastError: null,
    createdAt: new Date().toISOString()
  });

  writeAll(items);
  notify();
  return true;
}

export function removeFromQueue(id) {
  const next = readAll().filter((item) => item.id !== id);
  writeAll(next);
  notify();
}

export function discardItem(id) {
  removeFromQueue(id);
}

export function markItemFailed(id, message) {
  const items = readAll().map((item) =>
    item.id === id ? { ...item, status: 'failed', lastError: message || 'رفض الخادم الطلب' } : item
  );
  writeAll(items);
  notify();
}

function bumpAttempts(id) {
  const items = readAll().map((item) =>
    item.id === id ? { ...item, attempts: (item.attempts || 0) + 1 } : item
  );
  writeAll(items);
}

/**
 * Sends everything pending for the signed-in user. Stops at the first network failure so a
 * dead connection does not burn through every item's attempt counter.
 *
 * @returns {Promise<{sent: number, remaining: number}>}
 */
export async function flushQueue({ fetchImpl, baseUrl = '' } = {}) {
  const doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
  if (!doFetch) return { sent: 0, remaining: listQueue().length };

  const token = readToken();
  if (!token) return { sent: 0, remaining: listQueue().length };

  const owner = currentUserSuffix();
  let sent = 0;

  for (const item of readAll()) {
    if (item.owner !== owner) continue;
    if (item.status === 'failed') continue;
    if ((item.attempts || 0) >= MAX_ATTEMPTS) {
      markItemFailed(item.id, `تعذر الإرسال بعد ${MAX_ATTEMPTS} محاولات`);
      continue;
    }

    let response;
    try {
      response = await doFetch(`${baseUrl}${item.endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': item.idempotencyKey
        },
        body: item.body
      });
    } catch {
      // Still offline: keep everything and stop.
      break;
    }

    if (response.ok) {
      removeFromQueue(item.id);
      sent += 1;
      continue;
    }

    if (response.status === 409) {
      // Either the original request is still running or a key collision; retry later.
      bumpAttempts(item.id);
      continue;
    }

    let message = `رفض الخادم الطلب (${response.status})`;
    try {
      const payload = await response.json();
      if (payload && payload.message) message = payload.message;
    } catch {
      // keep the generic message
    }
    markItemFailed(item.id, message);
  }

  notify();
  return { sent, remaining: listQueue().length };
}

export const __testing = { STORAGE_KEY, MAX_ITEMS, MAX_ATTEMPTS };

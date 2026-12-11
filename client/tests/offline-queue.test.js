import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal localStorage so the queue can be exercised outside a browser.
class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

globalThis.localStorage = new MemoryStorage();
globalThis.localStorage.setItem('token', 'header.payload.signature-userA');

const {
  enqueueInvoice,
  listQueue,
  queueCount,
  flushQueue,
  removeFromQueue
} = await import('../src/services/offlineQueue.js');

function clearQueue() {
  listQueue().forEach((item) => removeFromQueue(item.id));
}

const saleBody = JSON.stringify({ items: [{ product_id: 1, quantity: 1 }] });

test.beforeEach(() => {
  clearQueue();
});

test('a sale is queued once even if the same key is submitted twice', () => {
  const first = enqueueInvoice({ endpoint: '/api/invoices', body: saleBody, idempotencyKey: 'key-aaaaaaaa-1' });
  const second = enqueueInvoice({ endpoint: '/api/invoices', body: saleBody, idempotencyKey: 'key-aaaaaaaa-1' });

  assert.equal(first, true);
  assert.equal(second, false, 'the same logical sale must not be queued twice');
  assert.equal(queueCount(), 1);
});

test('flush removes an item the server accepted', async () => {
  enqueueInvoice({ endpoint: '/api/invoices', body: saleBody, idempotencyKey: 'key-aaaaaaaa-2' });

  const sent = [];
  const fakeFetch = async (url, options) => {
    sent.push({ url, key: options.headers['Idempotency-Key'] });
    return { ok: true, status: 201, json: async () => ({ success: true }) };
  };

  const result = await flushQueue({ fetchImpl: fakeFetch });
  assert.equal(result.sent, 1);
  assert.equal(queueCount(), 0);
  assert.equal(sent[0].key, 'key-aaaaaaaa-2', 'the retry must reuse the original key');
});

test('a network failure keeps the sale for later', async () => {
  enqueueInvoice({ endpoint: '/api/invoices', body: saleBody, idempotencyKey: 'key-aaaaaaaa-3' });

  const fakeFetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  const result = await flushQueue({ fetchImpl: fakeFetch });
  assert.equal(result.sent, 0);
  assert.equal(queueCount(), 1, 'nothing may be lost while offline');
});

test('a rejected sale is kept and marked with the server message', async () => {
  enqueueInvoice({ endpoint: '/api/invoices', body: saleBody, idempotencyKey: 'key-aaaaaaaa-4' });

  const fakeFetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ success: false, message: 'الكمية غير متاحة في العهدة' })
  });

  await flushQueue({ fetchImpl: fakeFetch });
  const items = listQueue();
  assert.equal(items.length, 1);
  assert.equal(items[0].status, 'failed');
  assert.equal(items[0].lastError, 'الكمية غير متاحة في العهدة');

  // A failed item is not retried automatically.
  const again = await flushQueue({ fetchImpl: fakeFetch });
  assert.equal(again.sent, 0);
});

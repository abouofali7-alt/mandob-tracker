import test from 'node:test';
import assert from 'node:assert/strict';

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
}

globalThis.localStorage = new MemoryStorage();

const {
  touchActivity,
  lastActivityAt,
  isSessionExpired,
  markSessionStart,
  clearSessionActivity,
  IDLE_TIMEOUT_MS,
  __testing
} = await import('../src/utils/sessionGuard.js');

test.beforeEach(() => {
  clearSessionActivity();
});

test('a session with no recorded activity is treated as active', () => {
  assert.equal(lastActivityAt(), 0);
  assert.equal(isSessionExpired(), false);
});

test('activity is recorded and kept fresh', () => {
  markSessionStart();
  assert.ok(lastActivityAt() > 0);
  assert.equal(isSessionExpired(), false);
});

test('a session idle beyond the limit is expired', () => {
  const storage = globalThis.localStorage;
  storage.setItem(__testing.ACTIVITY_KEY, String(Date.now() - IDLE_TIMEOUT_MS - 1000));
  assert.equal(isSessionExpired(), true);

  storage.setItem(__testing.ACTIVITY_KEY, String(Date.now() - 60 * 1000));
  assert.equal(isSessionExpired(), false, 'one minute of idling must not expire the session');
});

test('writes are throttled but the timestamp still advances', () => {
  markSessionStart(1000);
  const first = lastActivityAt();
  assert.equal(touchActivity(2000), false, 'a write this soon must be skipped');
  assert.equal(lastActivityAt(), first);

  const later = 1000 + __testing.WRITE_THROTTLE_MS + 1;
  assert.equal(touchActivity(later), true);
  assert.equal(lastActivityAt(), later);
});

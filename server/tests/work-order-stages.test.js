const test = require('node:test');
const assert = require('node:assert/strict');

const { advanceMaintenanceStatus, MAINTENANCE_RANK } = require('../src/utils/workOrderStages');

function fakeExecutor() {
  const calls = [];
  return {
    calls,
    async runAsync(sql, params) {
      calls.push({ sql, params });
    }
  };
}

test('a maintenance trip moves forward one stage', async () => {
  const executor = fakeExecutor();
  const trip = { id: 7, category: 'maintenance', maintenance_status: 'received' };

  assert.equal(await advanceMaintenanceStatus(executor, trip, 'en_route'), true);
  assert.equal(executor.calls.length, 1);
  assert.deepEqual(executor.calls[0].params, ['en_route', 7, 'maintenance']);
  assert.equal(trip.maintenance_status, 'en_route', 'the in-memory copy must follow');
});

test('the stage never moves backwards', async () => {
  const executor = fakeExecutor();
  const trip = { id: 8, category: 'maintenance', maintenance_status: 'in_progress' };

  assert.equal(await advanceMaintenanceStatus(executor, trip, 'en_route'), false);
  assert.equal(executor.calls.length, 0);
  assert.equal(trip.maintenance_status, 'in_progress');
});

test('reaching the same stage again is a no-op', async () => {
  const executor = fakeExecutor();
  const trip = { id: 9, category: 'maintenance', maintenance_status: 'delivered' };

  assert.equal(await advanceMaintenanceStatus(executor, trip, 'delivered'), false);
  assert.equal(executor.calls.length, 0);
});

test('waiting for parts does not block the next stage', async () => {
  const executor = fakeExecutor();
  const trip = { id: 10, category: 'maintenance', maintenance_status: 'waiting_parts' };

  assert.equal(await advanceMaintenanceStatus(executor, trip, 'under_inspection'), true);
});

test('non-maintenance work orders are left alone', async () => {
  const executor = fakeExecutor();
  const trip = { id: 11, category: 'installation', maintenance_status: 'received' };

  assert.equal(await advanceMaintenanceStatus(executor, trip, 'en_route'), false);
  assert.equal(executor.calls.length, 0);
});

test('an unknown target stage is ignored', async () => {
  const executor = fakeExecutor();
  const trip = { id: 12, category: 'maintenance', maintenance_status: 'received' };

  assert.equal(await advanceMaintenanceStatus(executor, trip, 'teleported'), false);
  assert.equal(executor.calls.length, 0);
});

test('the ranking is strictly increasing', () => {
  assert.ok(MAINTENANCE_RANK.received < MAINTENANCE_RANK.en_route);
  assert.ok(MAINTENANCE_RANK.en_route < MAINTENANCE_RANK.under_inspection);
  assert.ok(MAINTENANCE_RANK.under_inspection < MAINTENANCE_RANK.in_progress);
  assert.ok(MAINTENANCE_RANK.in_progress < MAINTENANCE_RANK.repaired);
  assert.ok(MAINTENANCE_RANK.repaired < MAINTENANCE_RANK.delivered);
});

/**
 * Automatic maintenance-status progression for field work orders.
 *
 * The rep already performs the steps that imply a new stage (starting the trip, arriving at
 * the customer, returning to base, and the admin closing the order), but the stage field had
 * to be updated by hand. This helper moves it forward — and only forward — so a manual value
 * that is already ahead is never overwritten.
 */

const MAINTENANCE_RANK = {
  waiting_parts: 1,
  received: 1,
  en_route: 2,
  under_inspection: 3,
  in_progress: 4,
  repaired: 5,
  delivered: 6
};

/**
 * @param {{ runAsync: Function }} executor  db or transaction handle
 * @param {{ id: number, category?: string, maintenance_status?: string }} trip
 * @param {string} targetStatus
 * @returns {Promise<boolean>} true when the row was updated
 */
async function advanceMaintenanceStatus(executor, trip, targetStatus) {
  if (!trip || trip.category !== 'maintenance') return false;
  if (!Object.prototype.hasOwnProperty.call(MAINTENANCE_RANK, targetStatus)) return false;

  const current = trip.maintenance_status || 'received';
  const currentRank = Object.prototype.hasOwnProperty.call(MAINTENANCE_RANK, current)
    ? MAINTENANCE_RANK[current]
    : 0;

  if (currentRank >= MAINTENANCE_RANK[targetStatus]) return false;

  await executor.runAsync(
    'UPDATE trips SET maintenance_status = ? WHERE id = ? AND category = ?',
    [targetStatus, trip.id, 'maintenance']
  );

  // Keep the in-memory copy in sync so later calls in the same request see the new stage.
  trip.maintenance_status = targetStatus;
  return true;
}

module.exports = { MAINTENANCE_RANK, advanceMaintenanceStatus };

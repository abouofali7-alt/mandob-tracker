const { db } = require('../config/db');

/**
 * Checks if the customer has reached or exceeded their target milestone (invoices count or invoices total amount).
 * If target_invoices_count > 0 and count >= target, OR target_invoices_amount > 0 and amount >= target,
 * updates milestone_notified_at and emits a live WebSocket notification to administrators.
 */
async function checkAndTriggerCustomerMilestone(customerId, io) {
  if (!customerId) return null;

  try {
    const customer = await db.getAsync(
      'SELECT id, name, business_name, phone, target_invoices_count, target_invoices_amount, milestone_notified_at FROM customers WHERE id = ?',
      [customerId]
    );

    const targetCount = Number(customer?.target_invoices_count) || 0;
    const targetAmount = Number(customer?.target_invoices_amount) || 0;

    if (!customer || (targetCount <= 0 && targetAmount <= 0)) {
      return null;
    }

    if (customer.milestone_notified_at) {
      return null;
    }

    const countRow = await db.getAsync(
      'SELECT COUNT(*) as count, COALESCE(SUM(total_amount), 0) as total_amount FROM invoices WHERE customer_id = ?',
      [customerId]
    );

    const invoiceCount = countRow ? Number(countRow.count) : 0;
    const totalAmount = countRow ? Number(countRow.total_amount) : 0;

    const countReached = targetCount > 0 && invoiceCount >= targetCount;
    const amountReached = targetAmount > 0 && totalAmount >= targetAmount;

    if (countReached || amountReached) {
      const upd = await db.runAsync(
        'UPDATE customers SET milestone_notified_at = CURRENT_TIMESTAMP WHERE id = ? AND milestone_notified_at IS NULL',
        [customerId]
      );
      if ((upd?.changes || 0) !== 1) {
        return null;
      }

      const milestonePayload = {
        customer_id: customer.id,
        customer_name: customer.name,
        business_name: customer.business_name,
        phone: customer.phone,
        target_invoices_count: targetCount,
        target_invoices_amount: targetAmount,
        invoices_count: invoiceCount,
        total_invoices_amount: totalAmount,
        reason: countReached && amountReached ? 'both' : (countReached ? 'count' : 'amount'),
        timestamp: new Date().toISOString()
      };

      if (io) {
        io.to('role:admin').emit('customer-invoice-milestone', milestonePayload);
      }

      return milestonePayload;
    }

    return null;
  } catch (err) {
    console.error('Error checking customer milestone:', err);
    return null;
  }
}

module.exports = {
  checkAndTriggerCustomerMilestone
};

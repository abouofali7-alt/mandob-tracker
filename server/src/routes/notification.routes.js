const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin } = require('../middleware/auth');

// GET /api/notifications/summary - Aggregates all alerts, warnings, and pending requests for Admin
router.get('/summary', verifyToken, requireAdmin, async (req, res) => {
  try {
    // 1. Reserved Stock Alerts (Products whose stock is <= total reserved across active offers)
    const reservedStockAlerts = await db.allAsync(`
      SELECT 
        p.id as product_id,
        p.name as product_name,
        p.code as product_code,
        p.stock_quantity,
        COALESCE(SUM(oi.quantity), 0) as total_reserved,
        COUNT(DISTINCT o.id) as offers_count,
        GROUP_CONCAT(DISTINCT o.offer_number || ' (' || c.name || ')') as offer_details
      FROM customer_offer_items oi
      JOIN customer_offers o ON oi.offer_id = o.id
      JOIN products p ON oi.product_id = p.id
      JOIN customers c ON o.customer_id = c.id
      WHERE o.status = 'reserved'
      GROUP BY p.id
      HAVING p.stock_quantity <= total_reserved
      ORDER BY total_reserved DESC
    `);

    // 2. Low Stock Alerts (Stock <= min_stock or <= 5, all active non-bundle items)
    const lowStockAlerts = await db.allAsync(`
      SELECT id, code, name, item_type, stock_quantity, COALESCE(min_stock, 5) as min_stock, unit_price
      FROM products
      WHERE (item_type IS NULL OR item_type != 'bundle')
        AND (status = 'active' OR status IS NULL)
        AND stock_quantity <= COALESCE(min_stock, 5)
      ORDER BY stock_quantity ASC
    `);

    // 3. Manager Action Requests (Pending direct actions only - avoid double-counting synced requests)
    const actionRequests = await db.allAsync(`
      SELECT * FROM manager_action_requests 
      WHERE status = 'pending'
        AND (
          action_type IN ('edit', 'delete', 'sell_reserved_stock', 'cash_transfer', 'clock_out')
          OR action_type NOT IN ('discount', 'rep_expense', 'leave', 'overtime', 'advance')
        )
      ORDER BY id DESC
    `);

    // 4. Discount Requests (Pending)
    let discountRequests = [];
    try {
      discountRequests = await db.allAsync(`
        SELECT dr.*, COALESCE(u.name, 'مندوب') as rep_name, COALESCE(c.name, 'عميل') as customer_name, c.business_name
        FROM discount_requests dr
        LEFT JOIN users u ON dr.rep_id = u.id
        LEFT JOIN customers c ON dr.customer_id = c.id
        WHERE dr.status = 'pending'
        ORDER BY dr.id DESC
      `);
    } catch (e) {}

    // 5. Rep Expense Requests (Pending)
    let expenseRequests = [];
    try {
      expenseRequests = await db.allAsync(`
        SELECT er.*, COALESCE(u.name, 'مندوب') as rep_name, u.phone as rep_phone
        FROM rep_expense_requests er
        LEFT JOIN users u ON er.rep_id = u.id
        WHERE er.status = 'pending'
        ORDER BY er.id DESC
      `);
    } catch (e) {}

    // 6. Leave Requests (Pending from employee_leaves)
    let leaveRequests = [];
    try {
      leaveRequests = await db.allAsync(`
        SELECT el.*, COALESCE(u.name, e.name, 'موظف') as user_name
        FROM employee_leaves el
        LEFT JOIN users u ON el.user_id = u.id
        LEFT JOIN employees e ON el.employee_id = e.id
        WHERE el.status = 'pending'
        ORDER BY el.id DESC
      `);
    } catch (e) {}

    // 7. Overtime Requests (Pending)
    let overtimeRequests = [];
    try {
      overtimeRequests = await db.allAsync(`
        SELECT otr.*, COALESCE(u.name, 'موظف') as user_name
        FROM overtime_requests otr
        LEFT JOIN users u ON otr.user_id = u.id
        WHERE otr.status = 'pending'
        ORDER BY otr.id DESC
      `);
    } catch (e) {}

    // 7.1 Employee Advance Requests (Pending)
    let advanceRequests = [];
    try {
      advanceRequests = await db.allAsync(`
        SELECT ear.*, COALESCE(u.name, ear.user_name, 'موظف') as user_name
        FROM employee_advance_requests ear
        LEFT JOIN users u ON ear.user_id = u.id
        WHERE ear.status = 'pending'
        ORDER BY ear.id DESC
      `);
    } catch (e) {}

    // 7.2 Stock Transfer Requests (Pending)
    let stockRequests = [];
    try {
      const rawStockRequests = await db.allAsync(`
        SELECT sr.*, p.name as product_name, p.code as product_code, p.unit,
               COALESCE(u.name, 'موظف') as requester_name,
               sw1.name as side_vehicle_name,
               sw2.name as to_side_vehicle_name
        FROM stock_requests sr
        JOIN products p ON sr.product_id = p.id
        LEFT JOIN users u ON sr.requested_by_user_id = u.id
        LEFT JOIN side_warehouses sw1 ON sr.side_warehouse_id = sw1.id
        LEFT JOIN side_warehouses sw2 ON sr.to_side_warehouse_id = sw2.id
        WHERE sr.status = 'pending'
        ORDER BY sr.id DESC
      `);
      stockRequests = rawStockRequests.map((sr) => {
        const fromLabel = sr.from_warehouse === 'main' ? 'المقر الرئيسي' : (sr.side_vehicle_name || 'المخزن الجانبي');
        const toLabel = sr.to_warehouse === 'main'
          ? 'المقر الرئيسي'
          : (sr.to_side_vehicle_name || (sr.from_warehouse !== 'side' ? sr.side_vehicle_name : null) || 'المخزن الجانبي');
        const directionType =
          sr.from_warehouse === 'main' && sr.to_warehouse === 'side' ? 'outgoing_to_side' :
          sr.from_warehouse === 'side' && sr.to_warehouse === 'main' ? 'incoming_to_main' : 'between_vehicles';
        return {
          ...sr,
          from_label: fromLabel,
          to_label: toLabel,
          direction_type: directionType
        };
      });
    } catch (e) {}

    // 7.3 Password Reset Requests (Pending) - raised from the public "forgot password" form.
    let passwordResetRequests = [];
    try {
      passwordResetRequests = await db.allAsync(`
        SELECT prr.id, prr.user_id, prr.username, prr.requested_at,
               COALESCE(u.name, prr.username) as user_name, u.role, u.phone
        FROM password_reset_requests prr
        LEFT JOIN users u ON prr.user_id = u.id
        WHERE prr.status = 'pending'
        ORDER BY prr.requested_at ASC
      `);
    } catch (e) {}

    // 8. Active Reserved Offers (Awaiting final payment and invoice)
    const reservedOffers = await db.allAsync(`
      SELECT o.*, c.name as customer_name, c.business_name, c.phone as customer_phone,
             (SELECT COUNT(*) FROM customer_offer_items WHERE offer_id = o.id) as items_count
      FROM customer_offers o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.status = 'reserved'
      ORDER BY o.id DESC
    `);

    // 9. Customer Milestone Alerts (customers reaching target_invoices_count or target_invoices_amount)
    let customerMilestones = [];
    try {
      customerMilestones = await db.allAsync(`
        SELECT c.id, c.name, c.business_name, c.phone, c.target_invoices_count, c.target_invoices_amount, c.milestone_notified_at,
               COUNT(i.id) as invoices_count,
               COALESCE(SUM(i.total_amount), 0) as total_invoices_amount
        FROM customers c
        JOIN invoices i ON c.id = i.customer_id
        WHERE (c.target_invoices_count > 0 OR c.target_invoices_amount > 0)
        GROUP BY c.id
        HAVING (c.target_invoices_count > 0 AND invoices_count >= c.target_invoices_count)
            OR (c.target_invoices_amount > 0 AND total_invoices_amount >= c.target_invoices_amount)
        ORDER BY c.milestone_notified_at DESC, invoices_count DESC
      `);
    } catch (e) {
      console.error('Error fetching customer milestones:', e);
    }

    // Total Count of unread/pending items
    const totalCount = 
      (reservedStockAlerts?.length || 0) +
      (lowStockAlerts?.length || 0) +
      (actionRequests?.length || 0) +
      (discountRequests?.length || 0) +
      (expenseRequests?.length || 0) +
      (advanceRequests?.length || 0) +
      (stockRequests?.length || 0) +
      (leaveRequests?.length || 0) +
      (overtimeRequests?.length || 0) +
      (reservedOffers?.length || 0) +
      (customerMilestones?.length || 0) +
      (passwordResetRequests?.length || 0);

    res.json({
      success: true,
      total_count: totalCount,
      notifications: {
        reserved_stock_alerts: reservedStockAlerts || [],
        low_stock_alerts: lowStockAlerts || [],
        action_requests: actionRequests || [],
        discount_requests: discountRequests || [],
        expense_requests: expenseRequests || [],
        advance_requests: advanceRequests || [],
        stock_requests: stockRequests || [],
        leave_requests: leaveRequests || [],
        overtime_requests: overtimeRequests || [],
        reserved_offers: reservedOffers || [],
        customer_milestones: customerMilestones || [],
        password_reset_requests: passwordResetRequests || []
      }
    });
  } catch (err) {
    console.error('Error fetching notifications summary:', err);
    res.status(500).json({ success: false, message: 'خطأ في جلب مركز الإشعارات' });
  }
});

module.exports = router;

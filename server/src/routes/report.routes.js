const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');

// Subcategory labels mapping for expense classifications
const SUBCATEGORY_LABELS = {
  // Operational
  rent: 'إيجار المقر والمخازن',
  utilities: 'فواتير الكهرباء والمياه والغاز',
  internet_telecom: 'الإنترنت والاتصالات والهاتف',
  supplies_packaging: 'أدوات ومهمات ومستلزمات تغليف',
  cleaning_hospitality: 'بوفيه وضيافة ونظافة',
  facility_maintenance: 'صيانة المقر والأجهزة',
  marketing_ads: 'دعاية وتسويق وإعلانات',
  other_operational: 'مصروفات تشغيلية متنوعة',

  // Mandatory / Payroll
  basic_salaries: 'رواتب وأجور الموظفين الأساسية',
  employee_advances: 'سلف الموظفين المصروفة',
  sales_commissions: 'عمولات المبيعات والتحصيل',
  overtime_bonuses: 'مكافآت العمل الإضافي المعتمدة',
  insurance_taxes: 'التأمينات والرسوم الإلزامية',
  bonuses_incentives: 'مكافآت وحوافز إدارية',
  other_mandatory: 'مستحقات إلزامية أخرى',

  // Rep Transport
  fuel: 'وقود وبنزين',
  vehicle_maintenance: 'صيانة وإصلاح سيارات/دراجات',
  oil_change: 'تغيير زيوت وشحوم وفلاتر',
  tolls_road_fees: 'كارتات ورسوم طرق وموازين',
  parking: 'مواقف وجراجات وانتظار',
  spare_parts: 'قطع غيار وإطارات',
  license_fees: 'تراخيص وفحص دوري',
  travel_allowance: 'بدلات سفر وانتقال نقدي',
  other_transport: 'مصروفات انتقالات أخرى'
};

// GET /api/reports/overview - High level executive business overview
const requireReports = requireAdminOrPermission('reports');
router.get('/overview', verifyToken, requireReports, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;
    let dateFilterSales = '';
    let dateFilterPurchases = '';
    let dateFilterReturns = '';
    let dateFilterTrips = '';
    const dateParams = [];

    if (from_date && to_date) {
      dateFilterSales = ' AND date(created_at) >= date(?) AND date(created_at) <= date(?)';
      dateFilterPurchases = ' AND date(created_at) >= date(?) AND date(created_at) <= date(?)';
      dateFilterReturns = ' AND date(created_at) >= date(?) AND date(created_at) <= date(?)';
      dateFilterTrips = ' AND date(created_at) >= date(?) AND date(created_at) <= date(?)';
      dateParams.push(from_date, to_date);
    }

    // 1. Gross Sales & Revenue Breakdown (POS Cashier vs Reps)
    const salesSummary = await db.getAsync(`
      SELECT 
        COUNT(*) as total_invoices_count,
        COALESCE(SUM(total_amount), 0) as gross_sales_volume,
        COALESCE(SUM(paid_amount), 0) as total_cash_collected,
        COALESCE(SUM(remaining_amount), 0) as total_credit_sales,
        COALESCE(SUM(CASE WHEN trip_id = 0 OR rep_id IS NULL THEN total_amount ELSE 0 END), 0) as pos_direct_sales_volume,
        COALESCE(SUM(CASE WHEN trip_id > 0 THEN total_amount ELSE 0 END), 0) as rep_sales_volume,
        COUNT(CASE WHEN trip_id = 0 OR rep_id IS NULL THEN 1 END) as pos_invoices_count,
        COUNT(CASE WHEN trip_id > 0 THEN 1 END) as rep_invoices_count
      FROM invoices
      WHERE 1=1 ${from_date && to_date ? 'AND date(created_at) >= date(?) AND date(created_at) <= date(?)' : ''}
    `, dateParams);

    // 2. Sales Returns (مرتجع المبيعات)
    const returnsSummary = await db.getAsync(`
      SELECT 
        COUNT(*) as total_returns_count,
        COALESCE(SUM(total_refund_amount), 0) as total_refunded_amount,
        COALESCE((SELECT SUM(quantity) FROM return_items ${from_date && to_date ? 'WHERE return_id IN (SELECT id FROM returns WHERE date(created_at) >= date(?) AND date(created_at) <= date(?))' : ''}), 0) as total_returned_items
      FROM returns
      WHERE 1=1 ${from_date && to_date ? 'AND date(created_at) >= date(?) AND date(created_at) <= date(?)' : ''}
    `, from_date && to_date ? [...dateParams, ...dateParams] : []);

    // Net Sales = Gross Sales - Returns
    const grossSales = salesSummary.gross_sales_volume || 0;
    const returnAmount = returnsSummary.total_refunded_amount || 0;
    const netSalesVolume = Math.max(0, grossSales - returnAmount);

    // 3. Cost of Goods Sold (COGS) & Net Profit
    const profitEst = await db.getAsync(`
      SELECT 
        COALESCE(SUM(ii.quantity * pr.purchase_price), 0) as gross_cogs
      FROM invoice_items ii
      JOIN products pr ON ii.product_id = pr.id
      JOIN invoices inv ON ii.invoice_id = inv.id
      WHERE 1=1 ${from_date && to_date ? 'AND date(inv.created_at) >= date(?) AND date(inv.created_at) <= date(?)' : ''}
    `, dateParams);

    // Returned items cost saved
    const returnCogsEst = await db.getAsync(`
      SELECT 
        COALESCE(SUM(ri.quantity * pr.purchase_price), 0) as returned_cogs
      FROM return_items ri
      JOIN products pr ON ri.product_id = pr.id
      JOIN returns ret ON ri.return_id = ret.id
      WHERE 1=1 ${from_date && to_date ? 'AND date(ret.created_at) >= date(?) AND date(ret.created_at) <= date(?)' : ''}
    `, dateParams);

    const netCogs = Math.max(0, (profitEst.gross_cogs || 0) - (returnCogsEst.returned_cogs || 0));
    const grossProfit = Math.max(0, netSalesVolume - netCogs);

    // 4. Purchases & Supplier Payables
    const purchasesSummary = await db.getAsync(`
      SELECT 
        COUNT(*) as total_purchases_count,
        COALESCE(SUM(total_amount), 0) as total_purchases_volume,
        COALESCE(SUM(paid_amount), 0) as total_purchases_paid,
        COALESCE(SUM(remaining_amount), 0) as total_purchases_remaining
      FROM purchases
      WHERE 1=1 ${from_date && to_date ? 'AND date(created_at) >= date(?) AND date(created_at) <= date(?)' : ''}
    `, dateParams);

    // 5. Customer Debts & Supplier Debts
    const customerDebts = await db.getAsync('SELECT COALESCE(SUM(balance), 0) as total_customer_debt FROM customers');
    const supplierDebts = await db.getAsync('SELECT COALESCE(SUM(balance), 0) as total_supplier_debt FROM suppliers');

    // 6. Maintenance & Work Orders Summary
    const maintenanceSummary = await db.getAsync(`
      SELECT 
        COUNT(*) as total_orders,
        COALESCE(SUM(service_fee), 0) as total_service_fees,
        COALESCE(SUM(CASE WHEN maintenance_status = 'repaired' OR maintenance_status = 'delivered' THEN 1 ELSE 0 END), 0) as completed_orders
      FROM trips
      WHERE (order_type = 'service' OR order_type = 'both')
      ${from_date && to_date ? 'AND date(created_at) >= date(?) AND date(created_at) <= date(?)' : ''}
    `, dateParams);

    // 7. Multi-Warehouse Inventory Valuation & Breakdown
    const inventoryStats = await db.getAsync(`
      SELECT 
        COUNT(*) as total_items_count,
        COALESCE(SUM(stock_quantity), 0) as main_stock_units,
        COALESCE(SUM(side_stock_quantity), 0) as side_stock_units,
        COALESCE(SUM(stock_quantity + side_stock_quantity), 0) as total_units_in_stock,
        COALESCE(SUM(stock_quantity * purchase_price), 0) as main_cost_valuation,
        COALESCE(SUM(side_stock_quantity * purchase_price), 0) as side_cost_valuation,
        COALESCE(SUM((stock_quantity + side_stock_quantity) * purchase_price), 0) as cost_valuation,
        COALESCE(SUM((stock_quantity + side_stock_quantity) * unit_price), 0) as retail_valuation,
        COALESCE(SUM(CASE WHEN (status = 'active' OR status IS NULL) AND stock_quantity <= COALESCE(min_stock, 5) THEN 1 ELSE 0 END), 0) as low_stock_alerts_count,
        COALESCE(SUM(CASE WHEN side_stock_quantity > 0 THEN 1 ELSE 0 END), 0) as items_in_side_warehouse
      FROM products
      WHERE (item_type IS NULL OR item_type != 'bundle')
    `);

    // 8. Serial Numbers Statistics
    const serialStats = await db.getAsync(`
      SELECT 
        COUNT(*) as total_serials_count,
        COALESCE(SUM(CASE WHEN status = 'in_stock' THEN 1 ELSE 0 END), 0) as in_stock_serials,
        COALESCE(SUM(CASE WHEN status = 'sold' THEN 1 ELSE 0 END), 0) as sold_serials,
        COALESCE(SUM(CASE WHEN status = 'in_stock' AND warehouse = 'side' THEN 1 ELSE 0 END), 0) as side_serials
      FROM product_serials
    `);

    // 9. Total Net Commercial Income. Service fees are already folded into invoice totals
    // (the invoice builders add them into grossSubtotal), so they already sit inside
    // grossProfit — adding them again here inflated both revenue and profit.
    const totalOperatingRevenue = grossProfit;
    const totalNetIncome = totalOperatingRevenue; // backward compatibility

    // 10. HR & Payroll Overhead Summary
    const hrSummary = await db.getAsync(`
      SELECT 
        (SELECT COUNT(*) FROM employees WHERE status = 'active' AND id NOT IN (SELECT DISTINCT employee_id FROM users WHERE role = 'admin' AND employee_id IS NOT NULL)) as active_employees_count,
        COALESCE((SELECT SUM(basic_salary) FROM employees WHERE status = 'active' AND id NOT IN (SELECT DISTINCT employee_id FROM users WHERE role = 'admin' AND employee_id IS NOT NULL)), 0) as total_basic_salaries,
        COALESCE((SELECT SUM(commission_amount) FROM employee_commissions ${from_date && to_date ? 'WHERE date(created_at) >= date(?) AND date(created_at) <= date(?)' : ''}), 0) as total_commissions_earned,
        COALESCE((SELECT SUM(amount) FROM employee_advances WHERE status != 'rejected' ${from_date && to_date ? 'AND date(advance_date) >= date(?) AND date(advance_date) <= date(?)' : ''}), 0) as total_advances,
        COALESCE((SELECT SUM(amount) FROM employee_deductions WHERE 1=1 ${from_date && to_date ? 'AND date(deduction_date) >= date(?) AND date(deduction_date) <= date(?)' : ''}), 0) as total_deductions,
        COALESCE((SELECT SUM(late_deduction_amount) FROM employee_attendance WHERE 1=1 ${from_date && to_date ? 'AND date(attendance_date) >= date(?) AND date(attendance_date) <= date(?)' : ''}), 0) as total_late_deductions,
        COALESCE((SELECT SUM(overtime_bonus_amount) FROM employee_attendance WHERE 1=1 ${from_date && to_date ? 'AND date(attendance_date) >= date(?) AND date(attendance_date) <= date(?)' : ''}), 0) as total_overtime_bonuses
    `, from_date && to_date ? [from_date, to_date, from_date, to_date, from_date, to_date, from_date, to_date, from_date, to_date] : []);

    // 11. Expenses Summary (Comprehensive: Tree Expenses + Rep Transportation + Employee Advances + Salary Settlements)
    const expensesStats = await db.getAsync(`
      SELECT 
        COUNT(*) as count,
        COALESCE(SUM(amount), 0) as total,
        COALESCE(SUM(CASE WHEN main_category = 'operational' THEN amount ELSE 0 END), 0) as operational,
        COALESCE(SUM(CASE WHEN main_category = 'mandatory_payroll' THEN amount ELSE 0 END), 0) as mandatory_payroll,
        COALESCE(SUM(CASE WHEN main_category = 'rep_transport' THEN amount ELSE 0 END), 0) as rep_transport
      FROM expenses
      ${from_date && to_date ? 'WHERE date(expense_date) >= date(?) AND date(expense_date) <= date(?)' : ''}
    `, from_date && to_date ? [from_date, to_date] : []);

    const subcategoriesBreakdown = await db.allAsync(`
      SELECT 
        main_category,
        sub_category,
        COUNT(*) as count,
        COALESCE(SUM(amount), 0) as amount
      FROM expenses
      WHERE 1=1 ${from_date && to_date ? 'AND date(expense_date) >= date(?) AND date(expense_date) <= date(?)' : ''}
      GROUP BY main_category, sub_category
      ORDER BY amount DESC
    `, from_date && to_date ? [from_date, to_date] : []);

    // Advances disbursed during this period
    const advancesStats = await db.getAsync(`
      SELECT 
        COUNT(*) as count,
        COALESCE(SUM(amount), 0) as total
      FROM employee_advances
      WHERE status != 'rejected'
      ${from_date && to_date ? 'AND date(advance_date) >= date(?) AND date(advance_date) <= date(?)' : ''}
    `, from_date && to_date ? [from_date, to_date] : []);

    // Salary Settlements paid during this period
    const salarySettlementsStats = await db.getAsync(`
      SELECT 
        COUNT(*) as count,
        COALESCE(SUM(paid_amount), 0) as total_paid,
        COALESCE(SUM(net_salary), 0) as total_net_salary,
        COALESCE(SUM(basic_salary), 0) as total_basic_salary,
        COALESCE(SUM(total_commissions), 0) as total_commissions
      FROM employee_salary_settlements
      WHERE 1=1
      ${from_date && to_date ? 'AND date(payment_date) >= date(?) AND date(payment_date) <= date(?)' : ''}
    `, from_date && to_date ? [from_date, to_date] : []);

    const treeTotal = Number(expensesStats?.total || 0);
    const advancesTotal = Number(advancesStats?.total || 0);
    const salariesTotal = Number(salarySettlementsStats?.total_paid || 0);
    const grandTotalExpenses = treeTotal + advancesTotal + salariesTotal;

    const netProfit = totalOperatingRevenue - grandTotalExpenses;
    const netProfitMargin = netSalesVolume > 0 ? Number(((netProfit / netSalesVolume) * 100).toFixed(2)) : 0;

    // 12. Cash Drawer & Main Safe Balances
    const { getCashDrawerAndSafeBalances } = require('../utils/cashDrawerHelper');
    let drawerSafe = null;
    try {
      drawerSafe = await getCashDrawerAndSafeBalances();
    } catch (e) {}

    // 13. Discount Requests Overview
    const discountOverview = await db.getAsync(`
      SELECT 
        COUNT(*) as total_requests,
        COALESCE(SUM(requested_discount), 0) as total_requested,
        COALESCE(SUM(CASE WHEN status IN ('approved', 'modified') THEN COALESCE(approved_discount, requested_discount) ELSE 0 END), 0) as total_approved
      FROM discount_requests
      WHERE 1=1 ${from_date && to_date ? 'AND date(created_at) >= date(?) AND date(created_at) <= date(?)' : ''}
    `, dateParams);

    // 14. User Requests Summary
    const userRequestsOverview = await db.getAsync(`
      SELECT 
        COUNT(*) as total_requests,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_requests,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved_requests,
        SUM(CASE WHEN status = 'modified' THEN 1 ELSE 0 END) as modified_requests,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_requests
      FROM manager_action_requests
      WHERE 1=1 ${from_date && to_date ? 'AND date(created_at) >= date(?) AND date(created_at) <= date(?)' : ''}
    `, dateParams);

    res.json({
      success: true,
      sales: {
        ...salesSummary,
        net_sales_volume: netSalesVolume
      },
      returns: returnsSummary,
      cogs: netCogs,
      gross_cogs: profitEst.gross_cogs || 0,
      returned_cogs: returnCogsEst.returned_cogs || 0,
      gross_profit: grossProfit,
      total_net_income: totalOperatingRevenue,
      total_operating_revenue: totalOperatingRevenue,
      operating_profit: netProfit,
      net_profit: netProfit,
      net_profit_margin: netProfitMargin,
      purchases: purchasesSummary,
      customer_debt: customerDebts.total_customer_debt,
      supplier_debt: supplierDebts.total_supplier_debt,
      maintenance: maintenanceSummary,
      inventory: inventoryStats,
      serials: serialStats,
      hr: hrSummary,
      expenses: {
        count: (expensesStats?.count || 0) + (advancesStats?.count || 0) + (salarySettlementsStats?.count || 0),
        total: grandTotalExpenses,
        grand_total: grandTotalExpenses,
        tree_total: treeTotal,
        operational: Number(expensesStats?.operational || 0),
        rep_transport: Number(expensesStats?.rep_transport || 0),
        mandatory_payroll: Number(expensesStats?.mandatory_payroll || 0),
        advances_total: advancesTotal,
        advances_count: Number(advancesStats?.count || 0),
        salaries_total: salariesTotal,
        salaries_count: Number(salarySettlementsStats?.count || 0),
        subcategories: (subcategoriesBreakdown || []).map(sc => ({
          ...sc,
          label: SUBCATEGORY_LABELS[sc.sub_category] || sc.sub_category
        }))
      },
      drawer_safe: drawerSafe,
      discounts_summary: discountOverview,
      requests_summary: userRequestsOverview
    });
  } catch (error) {
    console.error('Error fetching overview report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج التقرير الشامل' });
  }
});

// GET /api/reports/cash-flow - Statement of Cash Flows
router.get('/cash-flow', verifyToken, requireReports, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;
    const dateParams = from_date && to_date ? [from_date, to_date] : [];
    const dateClause = from_date && to_date ? 'AND date(created_at) >= date(?) AND date(created_at) <= date(?)' : '';

    // Cash Inflows:
    // 1. Sales collected directly (non-split invoices + split payment legs)
    const invDateClause = from_date && to_date ? 'AND date(i.created_at) >= date(?) AND date(i.created_at) <= date(?)' : '';
    const salesCashSingle = await db.getAsync(`
      SELECT 
        COALESCE(SUM(paid_amount), 0) as total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' OR payment_method IS NULL THEN paid_amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN payment_method = 'instapay' THEN paid_amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN payment_method = 'vodafone_cash' THEN paid_amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN payment_method IN ('bank', 'card', 'check') THEN paid_amount ELSE 0 END), 0) as bank
      FROM invoices
      WHERE COALESCE(payment_method, 'cash') != 'split' ${dateClause}
    `, dateParams);
    const salesCashSplit = await db.getAsync(`
      SELECT 
        COALESCE(SUM(ip.amount), 0) as total,
        COALESCE(SUM(CASE WHEN ip.payment_method = 'cash' THEN ip.amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN ip.payment_method = 'instapay' THEN ip.amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN ip.payment_method = 'vodafone_cash' THEN ip.amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN ip.payment_method IN ('bank', 'card', 'check') THEN ip.amount ELSE 0 END), 0) as bank
      FROM invoice_payments ip
      JOIN invoices i ON ip.invoice_id = i.id
      WHERE 1=1 ${invDateClause}
    `, dateParams);
    const salesCash = {
      total: (salesCashSingle?.total || 0) + (salesCashSplit?.total || 0),
      cash: (salesCashSingle?.cash || 0) + (salesCashSplit?.cash || 0),
      instapay: (salesCashSingle?.instapay || 0) + (salesCashSplit?.instapay || 0),
      vodafone_cash: (salesCashSingle?.vodafone_cash || 0) + (salesCashSplit?.vodafone_cash || 0),
      bank: (salesCashSingle?.bank || 0) + (salesCashSplit?.bank || 0)
    };

    // 2. Customer Collections
    const customerCollections = await db.getAsync(`
      SELECT 
        COALESCE(SUM(amount), 0) as total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' OR payment_method IS NULL THEN amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN payment_method = 'instapay' THEN amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN payment_method = 'vodafone_cash' THEN amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN payment_method IN ('bank', 'card', 'check') THEN amount ELSE 0 END), 0) as bank
      FROM customer_payments
      WHERE 1=1 ${dateClause}
    `, dateParams);

    // 3. Partner Capital Injections
    const partnerDeposits = await db.getAsync(`
      SELECT 
        COALESCE(SUM(amount), 0) as total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' OR payment_method IS NULL THEN amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN payment_method = 'instapay' THEN amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN payment_method = 'vodafone_cash' THEN amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN payment_method IN ('bank', 'card', 'check') THEN amount ELSE 0 END), 0) as bank
      FROM partner_transactions
      WHERE type = 'capital_deposit' ${dateClause}
    `, dateParams);

    // Cash Outflows:
    // 1. Purchases Paid
    const purchasesPaid = await db.getAsync(`
      SELECT 
        COALESCE(SUM(paid_amount), 0) as total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' OR payment_method IS NULL THEN paid_amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN payment_method = 'instapay' THEN paid_amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN payment_method = 'vodafone_cash' THEN paid_amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN payment_method IN ('bank', 'card', 'check') THEN paid_amount ELSE 0 END), 0) as bank
      FROM purchases
      WHERE 1=1 ${dateClause}
    `, dateParams);

    // 2. Supplier Payments
    const supplierPayments = await db.getAsync(`
      SELECT 
        COALESCE(SUM(amount), 0) as total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' OR payment_method IS NULL THEN amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN payment_method = 'instapay' THEN amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN payment_method = 'vodafone_cash' THEN amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN payment_method IN ('bank', 'card', 'check') THEN amount ELSE 0 END), 0) as bank
      FROM supplier_payments
      WHERE 1=1 ${dateClause}
    `, dateParams);

    // 3. Sales Returns Cash Refunded
    const returnsRefunded = await db.getAsync(`
      SELECT 
        COALESCE(SUM(total_refund_amount), 0) as total,
        COALESCE(SUM(CASE WHEN refund_method = 'cash' OR refund_method IS NULL THEN total_refund_amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN refund_method = 'instapay' THEN total_refund_amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN refund_method = 'vodafone_cash' THEN total_refund_amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN refund_method IN ('bank', 'card', 'check') THEN total_refund_amount ELSE 0 END), 0) as bank
      FROM returns
      WHERE 1=1 ${dateClause}
    `, dateParams);

    // 4. Partner Personal Withdrawals
    const partnerWithdrawals = await db.getAsync(`
      SELECT 
        COALESCE(SUM(amount), 0) as total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' OR payment_method IS NULL THEN amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN payment_method = 'instapay' THEN amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN payment_method = 'vodafone_cash' THEN amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN payment_method IN ('bank', 'card', 'check') THEN amount ELSE 0 END), 0) as bank
      FROM partner_transactions
      WHERE type = 'withdrawal' ${dateClause}
    `, dateParams);

    // 5. General Expenses Outflows
    const generalExpenses = await db.getAsync(`
      SELECT 
        COALESCE(SUM(amount), 0) as total,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' OR payment_method IS NULL THEN amount ELSE 0 END), 0) as cash,
        COALESCE(SUM(CASE WHEN payment_method = 'instapay' THEN amount ELSE 0 END), 0) as instapay,
        COALESCE(SUM(CASE WHEN payment_method = 'vodafone_cash' THEN amount ELSE 0 END), 0) as vodafone_cash,
        COALESCE(SUM(CASE WHEN payment_method IN ('bank', 'card', 'check') THEN amount ELSE 0 END), 0) as bank,
        COALESCE(SUM(CASE WHEN main_category = 'operational' THEN amount ELSE 0 END), 0) as operational,
        COALESCE(SUM(CASE WHEN main_category = 'mandatory_payroll' THEN amount ELSE 0 END), 0) as mandatory_payroll,
        COALESCE(SUM(CASE WHEN main_category = 'rep_transport' THEN amount ELSE 0 END), 0) as rep_transport
      FROM expenses
      ${from_date && to_date ? 'WHERE date(expense_date) >= date(?) AND date(expense_date) <= date(?)' : ''}
    `, dateParams);

    const totalInflow = (salesCash.total || 0) + (customerCollections.total || 0) + (partnerDeposits.total || 0);
    const totalOutflow = (purchasesPaid.total || 0) + (supplierPayments.total || 0) + (returnsRefunded.total || 0) + (partnerWithdrawals.total || 0) + (generalExpenses.total || 0);
    const netCashFlow = totalInflow - totalOutflow;

    res.json({
      success: true,
      period: { from_date: from_date || 'all', to_date: to_date || 'all' },
      inflows: {
        total: totalInflow,
        sales_cash: salesCash,
        customer_collections: customerCollections,
        partner_deposits: partnerDeposits
      },
      outflows: {
        total: totalOutflow,
        purchases_paid: purchasesPaid,
        supplier_payments: supplierPayments,
        returns_refunded: returnsRefunded,
        partner_withdrawals: partnerWithdrawals,
        general_expenses: generalExpenses
      },
      net_cash_flow: netCashFlow
    });
  } catch (error) {
    console.error('Error fetching cash flow report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج تقرير التدفقات النقدية' });
  }
});

// GET /api/reports/sales - Detailed sales report with filters
router.get('/sales', verifyToken, requireReports, async (req, res) => {
  try {
    const { from_date, to_date, rep_id, customer_id, payment_method } = req.query;
    let query = `
      SELECT inv.*, 
        COALESCE(u.name, 'مبيعات الكاشير المباشرة') as rep_name,
        COALESCE(c.name, 'عميل نقدي سريع') as customer_name, 
        c.business_name as customer_business,
        (SELECT COUNT(*) FROM invoice_items WHERE invoice_id = inv.id) as items_count
      FROM invoices inv
      LEFT JOIN users u ON inv.rep_id = u.id
      LEFT JOIN customers c ON inv.customer_id = c.id
      WHERE 1=1
    `;
    const params = [];

    if (from_date) { query += ' AND date(inv.created_at) >= date(?)'; params.push(from_date); }
    if (to_date) { query += ' AND date(inv.created_at) <= date(?)'; params.push(to_date); }
    if (rep_id) { 
      if (rep_id === 'direct') {
        query += ' AND (inv.trip_id = 0 OR inv.rep_id IS NULL)';
      } else {
        query += ' AND inv.rep_id = ?'; 
        params.push(rep_id); 
      }
    }
    if (customer_id) { query += ' AND inv.customer_id = ?'; params.push(customer_id); }
    if (payment_method && payment_method !== 'all') {
      if (payment_method === 'split') {
        query += " AND inv.payment_method = 'split'";
      } else {
        query += " AND (inv.payment_method = ? OR (inv.payment_method = 'split' AND EXISTS (SELECT 1 FROM invoice_payments ip WHERE ip.invoice_id = inv.id AND ip.payment_method = ?)))";
        params.push(payment_method, payment_method);
      }
    }

    query += ' ORDER BY inv.id DESC';
    const invoices = await db.allAsync(query, params);

    res.json({ success: true, invoices });
  } catch (error) {
    console.error('Error fetching sales report:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب تقرير المبيعات' });
  }
});

// GET /api/reports/debts - Customers & Suppliers Debts Ledger
router.get('/debts', verifyToken, requireReports, async (req, res) => {
  try {
    const customersWithDebt = await db.allAsync(`
      SELECT id, name, business_name, phone, address, balance
      FROM customers
      WHERE balance > 0
      ORDER BY balance DESC
    `);

    const suppliersWithDebt = await db.allAsync(`
      SELECT id, name, company_name, phone, address, balance
      FROM suppliers
      WHERE balance > 0
      ORDER BY balance DESC
    `);

    res.json({
      success: true,
      customers_debts: customersWithDebt,
      suppliers_debts: suppliersWithDebt
    });
  } catch (error) {
    console.error('Error fetching debts report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج تقرير الديون' });
  }
});

// GET /api/reports/inventory-serials - Tracked Serials & Multi-Warehouse Stock status
router.get('/inventory-serials', verifyToken, requireReports, async (req, res) => {
  try {
    const productsStock = await db.allAsync(`
      SELECT id, code, name, category, unit, unit_price, purchase_price, 
        stock_quantity, side_stock_quantity, (stock_quantity + side_stock_quantity) as total_stock,
        min_stock,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = products.id AND status = 'in_stock') as in_stock_serials_count,
        (SELECT COUNT(*) FROM product_serials WHERE product_id = products.id AND status = 'sold') as sold_serials_count
      FROM products
      ORDER BY stock_quantity ASC
    `);

    const recentSerials = await db.allAsync(`
      SELECT ps.*, pr.name as product_name, pr.code as product_code, p.purchase_number
      FROM product_serials ps
      JOIN products pr ON ps.product_id = pr.id
      LEFT JOIN purchases p ON ps.purchase_id = p.id
      ORDER BY ps.id DESC
      LIMIT 150
    `);

    res.json({
      success: true,
      products: productsStock,
      serials: recentSerials
    });
  } catch (error) {
    console.error('Error fetching inventory report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج تقرير المخزون' });
  }
});

// GET /api/reports/reps-performance - Reps Productivity & Settlement Stats
router.get('/reps-performance', verifyToken, requireReports, async (req, res) => {
  try {
    const reps = await db.allAsync(`
      SELECT u.id, u.name, u.username, u.phone, u.status,
        (SELECT COUNT(*) FROM trips WHERE rep_id = u.id) as total_trips_count,
        (SELECT COUNT(*) FROM trips WHERE rep_id = u.id AND status = 'settled') as settled_trips_count,
        COALESCE((SELECT SUM(total_amount) FROM invoices WHERE rep_id = u.id), 0) as total_sales,
        COALESCE((SELECT SUM(paid_amount) FROM invoices WHERE rep_id = u.id), 0) as total_collected_cash,
        COALESCE((SELECT SUM(service_fee) FROM trips WHERE rep_id = u.id), 0) as total_maintenance_service_fees
      FROM users u
      WHERE u.role = 'rep'
      ORDER BY total_sales DESC
    `);

    res.json({ success: true, reps });
  } catch (error) {
    console.error('Error fetching reps performance report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج تقرير أداء المناديب' });
  }
});

// GET /api/reports/attendance - Detailed Attendance, Tardiness, Overtime & Biometric report
router.get('/attendance', verifyToken, requireReports, async (req, res) => {
  try {
    const { from_date, to_date, employee_id, status } = req.query;
    
    let whereClause = '1=1';
    const params = [];

    if (from_date && to_date) {
      whereClause += ' AND date(ea.attendance_date) >= date(?) AND date(ea.attendance_date) <= date(?)';
      params.push(from_date, to_date);
    }

    if (employee_id) {
      whereClause += ' AND ea.employee_id = ?';
      params.push(employee_id);
    }

    if (status) {
      whereClause += ' AND ea.status = ?';
      params.push(status);
    }

    // 1. Fetch detailed attendance records with employee info
    const records = await db.allAsync(`
      SELECT 
        ea.*,
        e.code as employee_code,
        e.name as employee_name,
        e.job_title as employee_job_title,
        e.phone as employee_phone,
        u.username as user_username
      FROM employee_attendance ea
      JOIN employees e ON ea.employee_id = e.id
      LEFT JOIN users u ON ea.user_id = u.id
      WHERE ${whereClause}
      ORDER BY date(ea.attendance_date) DESC, ea.clock_in DESC, ea.id DESC
    `, params);

    // 2. Fetch leaves in date range
    let leavesWhere = "el.status = 'approved'";
    const leavesParams = [];
    if (from_date && to_date) {
      leavesWhere += ' AND date(el.start_date) <= date(?) AND date(el.end_date) >= date(?)';
      leavesParams.push(to_date, from_date);
    }
    if (employee_id) {
      leavesWhere += ' AND el.employee_id = ?';
      leavesParams.push(employee_id);
    }

    const leaves = await db.allAsync(`
      SELECT el.*, e.name as employee_name, e.code as employee_code
      FROM employee_leaves el
      JOIN employees e ON el.employee_id = e.id
      WHERE ${leavesWhere}
      ORDER BY el.start_date DESC
    `, leavesParams);

    // 3. Aggregate KPI summaries
    const totalRecords = records.length;
    let presentCount = 0;
    let lateCount = 0;
    let totalLateMinutes = 0;
    let totalLateDeductions = 0;
    let overtimeCount = 0;
    let totalOvertimeMinutes = 0;
    let totalOvertimeBonuses = 0;
    const methodsBreakdown = { face: 0, fingerprint: 0, pin: 0, manual: 0 };

    records.forEach(r => {
      if (r.status === 'present') presentCount++;
      if (r.status === 'late' || Number(r.late_minutes) > 0) {
        lateCount++;
        totalLateMinutes += Number(r.late_minutes) || 0;
        totalLateDeductions += Number(r.late_deduction_amount) || 0;
      }
      if (Number(r.overtime_minutes) > 0 || Number(r.overtime_bonus_amount) > 0) {
        overtimeCount++;
        totalOvertimeMinutes += Number(r.overtime_minutes) || 0;
        totalOvertimeBonuses += Number(r.overtime_bonus_amount) || 0;
      }
      const m = r.clock_in_method || 'manual';
      if (methodsBreakdown[m] !== undefined) {
        methodsBreakdown[m]++;
      } else {
        methodsBreakdown.manual++;
      }
    });

    const totalLeaveDays = leaves.reduce((sum, l) => sum + (Number(l.days_count) || 0), 0);

    res.json({
      success: true,
      summary: {
        total_records: totalRecords,
        present_count: presentCount,
        late_count: lateCount,
        total_late_minutes: totalLateMinutes,
        total_late_deductions: totalLateDeductions,
        overtime_count: overtimeCount,
        total_overtime_minutes: totalOvertimeMinutes,
        total_overtime_hours: Number((totalOvertimeMinutes / 60).toFixed(1)),
        total_overtime_bonuses: totalOvertimeBonuses,
        leaves_count: leaves.length,
        total_leave_days: totalLeaveDays,
        methods_breakdown: methodsBreakdown
      },
      records,
      leaves
    });
  } catch (error) {
    console.error('Error in attendance report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج تقرير الحضور والانصراف' });
  }
});

// GET /api/reports/payroll - Staff Payroll Sheet & Financial Compensations Report
router.get('/payroll', verifyToken, requireReports, async (req, res) => {
  try {
    const { from_date, to_date, employee_id } = req.query;

    let empWhere = "status != 'deleted' AND id NOT IN (SELECT DISTINCT employee_id FROM users WHERE role = 'admin' AND employee_id IS NOT NULL)";
    const empParams = [];
    if (employee_id) {
      empWhere += ' AND id = ?';
      empParams.push(employee_id);
    }

    const employees = await db.allAsync(`
      SELECT * FROM employees WHERE ${empWhere} ORDER BY id ASC
    `, empParams);

    const payrollList = [];
    let grandBasicSalaries = 0;
    let grandCommissions = 0;
    let grandOvertimeBonuses = 0;
    let grandGrossEarnings = 0;
    let grandAdvances = 0;
    let grandDeductions = 0;
    let grandLateDeductions = 0;
    let grandAllDeductions = 0;
    let grandNetPayable = 0;

    for (const emp of employees) {
      // 1. Commissions in range
      let commQuery = 'SELECT COALESCE(SUM(commission_amount), 0) as total FROM employee_commissions WHERE employee_id = ?';
      const commParams = [emp.id];
      if (from_date && to_date) {
        commQuery += ' AND date(created_at) >= date(?) AND date(created_at) <= date(?)';
        commParams.push(from_date, to_date);
      }
      const commRes = await db.getAsync(commQuery, commParams);
      const commissionsAmount = Number(commRes?.total || 0);

      // 2. Attendance stats & overtime/late deductions in range
      let attQuery = `
        SELECT 
          COUNT(*) as work_days_count,
          COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) as present_days,
          COALESCE(SUM(CASE WHEN status = 'late' OR late_minutes > 0 THEN 1 ELSE 0 END), 0) as late_days,
          COALESCE(SUM(late_minutes), 0) as total_late_minutes,
          COALESCE(SUM(late_deduction_amount), 0) as total_late_deductions,
          COALESCE(SUM(overtime_minutes), 0) as total_overtime_minutes,
          COALESCE(SUM(overtime_bonus_amount), 0) as total_overtime_bonuses
        FROM employee_attendance
        WHERE employee_id = ?
      `;
      const attParams = [emp.id];
      if (from_date && to_date) {
        attQuery += ' AND date(attendance_date) >= date(?) AND date(attendance_date) <= date(?)';
        attParams.push(from_date, to_date);
      }
      const attRes = await db.getAsync(attQuery, attParams);
      const overtimeBonus = Number(attRes?.total_overtime_bonuses || 0);
      const lateDeduction = Number(attRes?.total_late_deductions || 0);
      const overtimeMinutes = Number(attRes?.total_overtime_minutes || 0);

      // 3. Advances in range
      let advQuery = `
        SELECT COALESCE(SUM(amount), 0) as total 
        FROM employee_advances 
        WHERE employee_id = ? AND status != 'rejected'
      `;
      const advParams = [emp.id];
      if (from_date && to_date) {
        advQuery += ' AND date(advance_date) >= date(?) AND date(advance_date) <= date(?)';
        advParams.push(from_date, to_date);
      }
      const advRes = await db.getAsync(advQuery, advParams);
      const advancesAmount = Number(advRes?.total || 0);

      // 4. Deductions / penalties in range
      let dedQuery = `
        SELECT COALESCE(SUM(amount), 0) as total 
        FROM employee_deductions 
        WHERE employee_id = ?
      `;
      const dedParams = [emp.id];
      if (from_date && to_date) {
        dedQuery += ' AND date(deduction_date) >= date(?) AND date(deduction_date) <= date(?)';
        dedParams.push(from_date, to_date);
      }
      const dedRes = await db.getAsync(dedQuery, dedParams);
      const deductionsAmount = Number(dedRes?.total || 0);

      // 5. Leaves taken in year
      const yearLeaves = await db.getAsync(`
        SELECT COALESCE(SUM(days_count), 0) as total
        FROM employee_leaves
        WHERE employee_id = ? AND status = 'approved' AND strftime('%Y', start_date) = strftime('%Y', 'now')
      `, [emp.id]);
      const allowedLeaves = Number(emp.allowed_leave_days || 21);
      const leavesTakenYear = Number(yearLeaves?.total || 0);

      // Calculations
      const basicSalary = Number(emp.basic_salary || 0);
      let baseForGross = basicSalary;
      if (emp.salary_type === 'commission') {
        baseForGross = 0;
      }
      const grossEarnings = baseForGross + commissionsAmount + overtimeBonus;
      const totalEmpDeductions = advancesAmount + deductionsAmount + lateDeduction;
      const netPayable = Math.max(0, grossEarnings - totalEmpDeductions);

      grandBasicSalaries += basicSalary;
      grandCommissions += commissionsAmount;
      grandOvertimeBonuses += overtimeBonus;
      grandGrossEarnings += grossEarnings;
      grandAdvances += advancesAmount;
      grandDeductions += deductionsAmount;
      grandLateDeductions += lateDeduction;
      grandAllDeductions += totalEmpDeductions;
      grandNetPayable += netPayable;

      payrollList.push({
        employee_id: emp.id,
        code: emp.code,
        name: emp.name,
        phone: emp.phone,
        job_title: emp.job_title,
        salary_type: emp.salary_type,
        status: emp.status,
        basic_salary: basicSalary,
        commissions_amount: commissionsAmount,
        overtime_bonus_amount: overtimeBonus,
        overtime_minutes: overtimeMinutes,
        overtime_hours: Number((overtimeMinutes / 60).toFixed(1)),
        gross_earnings: grossEarnings,
        advances_amount: advancesAmount,
        deductions_amount: deductionsAmount,
        late_deduction_amount: lateDeduction,
        total_deductions: totalEmpDeductions,
        net_payable: netPayable,
        attendance_stats: {
          work_days: Number(attRes?.work_days_count || 0),
          present_days: Number(attRes?.present_days || 0),
          late_days: Number(attRes?.late_days || 0),
          late_minutes: Number(attRes?.total_late_minutes || 0)
        },
        leaves_summary: {
          allowed: allowedLeaves,
          taken_in_year: leavesTakenYear,
          remaining: Math.max(0, allowedLeaves - leavesTakenYear)
        }
      });
    }

    res.json({
      success: true,
      period: { from_date: from_date || null, to_date: to_date || null },
      summary: {
        total_employees: employees.length,
        total_basic_salaries: grandBasicSalaries,
        total_commissions: grandCommissions,
        total_overtime_bonuses: grandOvertimeBonuses,
        total_gross_earnings: grandGrossEarnings,
        total_advances: grandAdvances,
        total_deductions: grandDeductions,
        total_late_deductions: grandLateDeductions,
        total_all_deductions: grandAllDeductions,
        total_net_payable: grandNetPayable
      },
      payroll: payrollList
    });
  } catch (error) {
    console.error('Error in payroll report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج كشف الرواتب' });
  }
});

// GET /api/reports/dashboard-charts - Comprehensive aggregated data for Dashboard visual charts
router.get('/dashboard-charts', verifyToken, requireReports, async (req, res) => {
  try {
    const days = parseInt(req.query.days, 10) || 30;
    
    // 1. Daily sales timeline for the last `days` days
    const rawTimeline = await db.allAsync(`
      SELECT 
        date(created_at) as date,
        COUNT(*) as count,
        COALESCE(SUM(total_amount), 0) as total_sales,
        COALESCE(SUM(paid_amount), 0) as cash_collected,
        COALESCE(SUM(remaining_amount), 0) as credit_sales
      FROM invoices
      WHERE created_at >= date('now', '-' || ? || ' days')
      GROUP BY date(created_at)
      ORDER BY date(created_at) ASC
    `, [days]);

    const rawReturnsTimeline = await db.allAsync(`
      SELECT 
        date(created_at) as date,
        COUNT(*) as count,
        COALESCE(SUM(total_refund_amount), 0) as total_refunded
      FROM returns
      WHERE created_at >= date('now', '-' || ? || ' days')
      GROUP BY date(created_at)
    `, [days]);

    const returnsMap = {};
    rawReturnsTimeline.forEach(r => {
      returnsMap[r.date] = r.total_refunded;
    });

    // Build continuous timeline array of all days
    const timeline = [];
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const existing = rawTimeline.find(t => t.date === dateStr);
      timeline.push({
        date: dateStr,
        count: existing ? existing.count : 0,
        total_sales: existing ? Number(existing.total_sales) : 0,
        cash_collected: existing ? Number(existing.cash_collected) : 0,
        credit_sales: existing ? Number(existing.credit_sales) : 0,
        returns_amount: returnsMap[dateStr] ? Number(returnsMap[dateStr]) : 0
      });
    }

    // 2. Payment Methods distribution (including split invoice legs)
    const payMethodsSingle = await db.allAsync(`
      SELECT 
        COALESCE(payment_method, 'cash') as method,
        COUNT(*) as count,
        COALESCE(SUM(paid_amount), 0) as total_paid,
        COALESCE(SUM(remaining_amount), 0) as total_remaining
      FROM invoices
      WHERE COALESCE(payment_method, 'cash') != 'split'
      GROUP BY COALESCE(payment_method, 'cash')
    `);
    const payMethodsSplit = await db.allAsync(`
      SELECT
        ip.payment_method as method,
        COUNT(*) as count,
        COALESCE(SUM(ip.amount), 0) as total_paid,
        0 as total_remaining
      FROM invoice_payments ip
      GROUP BY ip.payment_method
    `);
    const mergedPayMap = new Map();
    [...payMethodsSingle, ...payMethodsSplit].forEach(row => {
      const cur = mergedPayMap.get(row.method) || { method: row.method, count: 0, total_paid: 0, total_remaining: 0 };
      cur.count += Number(row.count || 0);
      cur.total_paid += Number(row.total_paid || 0);
      cur.total_remaining += Number(row.total_remaining || 0);
      mergedPayMap.set(row.method, cur);
    });
    const payMethodsRaw = [...mergedPayMap.values()];

    let totalCreditAll = 0;
    const paymentMethods = [];

    const methodLabels = {
      cash: 'نقدي (كاش)',
      instapay: 'انستاباي (Instapay)',
      vodafone_cash: 'فودافون كاش (Vodafone)',
      bank: 'تحويل بنكي / فيزا',
      card: 'بطاقة دفع إلكتروني',
      check: 'شيك مصرفي'
    };

    payMethodsRaw.forEach(p => {
      totalCreditAll += Number(p.total_remaining);
      paymentMethods.push({
        method: p.method,
        label: methodLabels[p.method] || p.method,
        count: p.count,
        total: Number(p.total_paid)
      });
    });

    if (totalCreditAll > 0) {
      paymentMethods.push({
        method: 'credit',
        label: 'مبيعات آجلة (ذمم مدينة)',
        count: 0,
        total: totalCreditAll
      });
    }

    // 3. Financial breakdown & margins
    const salesSummary = await db.getAsync(`
      SELECT 
        COALESCE(SUM(total_amount), 0) as gross_sales,
        COALESCE(SUM(paid_amount), 0) as cash_collected,
        COALESCE(SUM(remaining_amount), 0) as credit_sales,
        COUNT(*) as invoices_count
      FROM invoices
    `);

    const returnsSummary = await db.getAsync(`
      SELECT 
        COALESCE(SUM(total_refund_amount), 0) as total_refunded,
        COUNT(*) as returns_count
      FROM returns
    `);

    const cogsSummary = await db.getAsync(`
      SELECT 
        COALESCE(SUM(ii.quantity * pr.purchase_price), 0) as cogs
      FROM invoice_items ii
      JOIN products pr ON ii.product_id = pr.id
    `);

    const returnCogsSummary = await db.getAsync(`
      SELECT 
        COALESCE(SUM(ri.quantity * pr.purchase_price), 0) as returned_cogs
      FROM return_items ri
      JOIN products pr ON ri.product_id = pr.id
    `);

    const maintenanceSummary = await db.getAsync(`
      SELECT 
        COALESCE(SUM(service_fee), 0) as total_service_fees,
        COUNT(*) as total_orders
      FROM trips
      WHERE (order_type = 'service' OR order_type = 'both')
    `);

    const purchasesSummary = await db.getAsync(`
      SELECT 
        COALESCE(SUM(total_amount), 0) as total_purchases,
        COALESCE(SUM(paid_amount), 0) as purchases_paid,
        COALESCE(SUM(remaining_amount), 0) as purchases_remaining,
        COUNT(*) as purchases_count
      FROM purchases
    `);

    const grossSales = Number(salesSummary?.gross_sales || 0);
    const returnsRefunded = Number(returnsSummary?.total_refunded || 0);
    const netSales = Math.max(0, grossSales - returnsRefunded);
    const netCogs = Math.max(0, Number(cogsSummary?.cogs || 0) - Number(returnCogsSummary?.returned_cogs || 0));
    const grossProfit = Math.max(0, netSales - netCogs);
    const serviceFees = Number(maintenanceSummary?.total_service_fees || 0);
    // Service fees are already inside grossProfit (they are part of invoice totals), so
    // they must not be added a second time here.
    const netCommercialIncome = grossProfit;
    const profitMargin = netSales > 0 ? ((grossProfit / netSales) * 100).toFixed(1) : 0;

    // 4. Multi-Warehouse Inventory & Valuation
    const warehouseStats = await db.getAsync(`
      SELECT 
        COUNT(*) as total_products,
        COALESCE(SUM(stock_quantity), 0) as main_stock_units,
        COALESCE(SUM(side_stock_quantity), 0) as side_stock_units,
        COALESCE(SUM(stock_quantity + side_stock_quantity), 0) as total_units,
        COALESCE(SUM(stock_quantity * purchase_price), 0) as main_cost_valuation,
        COALESCE(SUM(side_stock_quantity * purchase_price), 0) as side_cost_valuation,
        COALESCE(SUM((stock_quantity + side_stock_quantity) * purchase_price), 0) as total_cost_valuation,
        COALESCE(SUM((stock_quantity + side_stock_quantity) * unit_price), 0) as total_retail_valuation,
        COALESCE(SUM(CASE WHEN (status = 'active' OR status IS NULL) AND stock_quantity <= COALESCE(min_stock, 5) THEN 1 ELSE 0 END), 0) as low_stock_alerts_count,
        COALESCE(SUM(CASE WHEN side_stock_quantity > 0 THEN 1 ELSE 0 END), 0) as side_items_count
      FROM products
      WHERE (item_type IS NULL OR item_type != 'bundle')
    `);

    const serialsStats = await db.getAsync(`
      SELECT 
        COUNT(*) as total_serials,
        COALESCE(SUM(CASE WHEN status = 'in_stock' AND (warehouse = 'main' OR warehouse IS NULL) THEN 1 ELSE 0 END), 0) as main_serials,
        COALESCE(SUM(CASE WHEN status = 'in_stock' AND warehouse = 'side' THEN 1 ELSE 0 END), 0) as side_serials,
        COALESCE(SUM(CASE WHEN status = 'sold' THEN 1 ELSE 0 END), 0) as sold_serials
      FROM product_serials
    `);

    // 5. Operations Mix
    const opsPos = await db.getAsync(`
      SELECT COUNT(*) as count, COALESCE(SUM(total_amount), 0) as volume 
      FROM invoices 
      WHERE trip_id = 0 OR rep_id IS NULL
    `);
    const opsReps = await db.getAsync(`
      SELECT COUNT(*) as count, COALESCE(SUM(total_amount), 0) as volume 
      FROM invoices 
      WHERE trip_id > 0
    `);

    // 6. Debts Ratio
    const customerDebts = await db.getAsync('SELECT COUNT(*) as count, COALESCE(SUM(balance), 0) as total FROM customers WHERE balance > 0');
    const supplierDebts = await db.getAsync('SELECT COUNT(*) as count, COALESCE(SUM(balance), 0) as total FROM suppliers WHERE balance > 0');

    // 7. Top Selling Products
    const topProducts = await db.allAsync(`
      SELECT 
        ii.product_id,
        p.name as product_name,
        COALESCE(p.category, 'عام') as category,
        SUM(ii.quantity) as quantity_sold,
        SUM(ii.total_price) as total_revenue,
        SUM(ii.total_price - (ii.quantity * p.purchase_price)) as estimated_profit
      FROM invoice_items ii
      JOIN products p ON ii.product_id = p.id
      GROUP BY ii.product_id
      ORDER BY total_revenue DESC
      LIMIT 8
    `);

    // 8. Top Categories
    const topCategories = await db.allAsync(`
      SELECT 
        COALESCE(p.category, 'عام') as category,
        SUM(ii.quantity) as total_quantity,
        SUM(ii.total_price) as total_revenue
      FROM invoice_items ii
      JOIN products p ON ii.product_id = p.id
      GROUP BY p.category
      ORDER BY total_revenue DESC
      LIMIT 5
    `);

    res.json({
      success: true,
      timeline,
      payment_methods: paymentMethods,
      financial_breakdown: {
        gross_sales: grossSales,
        returns_refunded: returnsRefunded,
        net_sales: netSales,
        net_cogs: netCogs,
        gross_profit: grossProfit,
        profit_margin: Number(profitMargin),
        service_fees: serviceFees,
        net_commercial_income: netCommercialIncome,
        purchases_total: Number(purchasesSummary?.total_purchases || 0),
        purchases_paid: Number(purchasesSummary?.purchases_paid || 0),
        purchases_remaining: Number(purchasesSummary?.purchases_remaining || 0)
      },
      warehouse_comparison: {
        ...warehouseStats,
        serials: serialsStats
      },
      operations_mix: {
        pos: { count: opsPos?.count || 0, volume: Number(opsPos?.volume || 0) },
        reps: { count: opsReps?.count || 0, volume: Number(opsReps?.volume || 0) },
        returns: { count: returnsSummary?.returns_count || 0, volume: returnsRefunded },
        work_orders: { count: maintenanceSummary?.total_orders || 0, volume: serviceFees }
      },
      debts_ratio: {
        customers: { count: customerDebts?.count || 0, total: Number(customerDebts?.total || 0) },
        suppliers: { count: supplierDebts?.count || 0, total: Number(supplierDebts?.total || 0) }
      },
      top_products: topProducts || [],
      top_categories: topCategories || []
    });
  } catch (error) {
    console.error('Error in dashboard charts API:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج بيانات الرسوم البيانية' });
  }
});

// GET /api/reports/drawer-safe - Daily Cash Journal, Main Safe, and Transfers Report
router.get('/drawer-safe', verifyToken, requireReports, async (req, res) => {
  try {
    const { from_date, to_date } = req.query;
    const { syncHistoricalTransactionsToDrawer, getCashDrawerAndSafeBalances } = require('../utils/cashDrawerHelper');
    await syncHistoricalTransactionsToDrawer();

    const currentBalances = await getCashDrawerAndSafeBalances();

    let txDateClause = '';
    let trfDateClause = '';
    const dateParams = [];

    if (from_date && to_date) {
      txDateClause = ' AND date(created_at, "localtime") >= date(?) AND date(created_at, "localtime") <= date(?)';
      trfDateClause = ' AND date(st.created_at, "localtime") >= date(?) AND date(st.created_at, "localtime") <= date(?)';
      dateParams.push(from_date, to_date);
    }

    // Period Inflows
    const periodInflows = await db.allAsync(`
      SELECT category, payment_method, SUM(amount) as total, COUNT(*) as count
      FROM cash_drawer_transactions
      WHERE transaction_type = 'inflow' ${txDateClause}
      GROUP BY category, payment_method
    `, dateParams);

    // Period Outflows
    const periodOutflows = await db.allAsync(`
      SELECT category, payment_method, SUM(amount) as total, COUNT(*) as count
      FROM cash_drawer_transactions
      WHERE transaction_type = 'outflow' ${txDateClause}
      GROUP BY category, payment_method
    `, dateParams);

    // Period Totals
    let totalInflow = 0;
    let totalOutflow = 0;
    const methodBreakdown = { cash: 0, instapay: 0, vodafone_cash: 0, bank: 0 };
    const categoryInflow = {};
    const categoryOutflow = {};

    periodInflows.forEach(r => {
      totalInflow += (r.total || 0);
      methodBreakdown[r.payment_method] = (methodBreakdown[r.payment_method] || 0) + (r.total || 0);
      categoryInflow[r.category] = (categoryInflow[r.category] || 0) + (r.total || 0);
    });

    periodOutflows.forEach(r => {
      totalOutflow += (r.total || 0);
      methodBreakdown[r.payment_method] = (methodBreakdown[r.payment_method] || 0) - (r.total || 0);
      categoryOutflow[r.category] = (categoryOutflow[r.category] || 0) + (r.total || 0);
    });

    // Safe Transfers during period
    const transfers = await db.allAsync(`
      SELECT st.*, 
             COALESCE(st.approved_by_name, u_adm.name, 'المدير العام') as admin_responder_name
      FROM safe_transfers st
      LEFT JOIN users u_adm ON st.approved_by_id = u_adm.id
      WHERE 1=1 ${trfDateClause}
      ORDER BY st.id DESC
    `, dateParams);

    // Recent Transactions in period (up to 300)
    const transactions = await db.allAsync(`
      SELECT * FROM cash_drawer_transactions
      WHERE 1=1 ${txDateClause}
      ORDER BY id DESC
      LIMIT 300
    `, dateParams);

    res.json({
      success: true,
      current_balances: currentBalances,
      period: {
        from_date: from_date || 'all',
        to_date: to_date || 'all',
        total_inflow: totalInflow,
        total_outflow: totalOutflow,
        net_flow: totalInflow - totalOutflow,
        transactions_count: transactions.length,
        method_breakdown: methodBreakdown,
        category_inflow: categoryInflow,
        category_outflow: categoryOutflow
      },
      transfers: transfers,
      transactions: transactions
    });
  } catch (error) {
    console.error('Error fetching drawer & safe report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج تقرير الدرج والخزنة' });
  }
});

// GET /api/reports/user-requests - User Requests & Manager Decisions Audit Report
router.get('/user-requests', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { from_date, to_date, action_type } = req.query;
    const { syncAllUserRequestsToManagerRequests } = require('../utils/actionRequestHelper');
    await syncAllUserRequestsToManagerRequests();

    let sql = 'SELECT * FROM manager_action_requests WHERE 1=1';
    const params = [];

    if (from_date && to_date) {
      sql += ' AND date(created_at) >= date(?) AND date(created_at) <= date(?)';
      params.push(from_date, to_date);
    }

    if (action_type && action_type !== 'all') {
      sql += ' AND action_type = ?';
      params.push(action_type);
    }

    sql += ' ORDER BY id DESC';

    const requests = await db.allAsync(sql, params);

    // Aggregate statistics
    let total = requests.length;
    let pending = 0;
    let approved = 0;
    let modified = 0;
    let rejected = 0;

    const byType = {};
    const byUser = {};

    requests.forEach(r => {
      if (r.status === 'pending') pending++;
      else if (r.status === 'approved') approved++;
      else if (r.status === 'modified') modified++;
      else if (r.status === 'rejected') rejected++;

      byType[r.action_type] = (byType[r.action_type] || 0) + 1;

      const uKey = r.user_name || 'غير محدد';
      if (!byUser[uKey]) {
        byUser[uKey] = { name: uKey, role: r.user_role, total: 0, approved: 0, modified: 0, rejected: 0, pending: 0 };
      }
      byUser[uKey].total++;
      if (r.status === 'approved') byUser[uKey].approved++;
      else if (r.status === 'modified') byUser[uKey].modified++;
      else if (r.status === 'rejected') byUser[uKey].rejected++;
      else if (r.status === 'pending') byUser[uKey].pending++;
    });

    const userRankings = Object.values(byUser).sort((a, b) => b.total - a.total);

    res.json({
      success: true,
      period: { from_date: from_date || 'all', to_date: to_date || 'all' },
      kpis: {
        total,
        pending,
        approved,
        modified,
        rejected,
        resolution_rate: total > 0 ? Math.round(((approved + modified + rejected) / total) * 100) : 100,
        approval_rate: (approved + modified + rejected) > 0 ? Math.round(((approved + modified) / (approved + modified + rejected)) * 100) : 0
      },
      by_type: byType,
      user_rankings: userRankings,
      requests: requests.slice(0, 250)
    });
  } catch (error) {
    console.error('Error fetching user requests report:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج تقرير طلبات المستخدمين' });
  }
});

module.exports = router;

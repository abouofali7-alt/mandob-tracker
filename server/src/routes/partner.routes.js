const express = require('express');
const router = express.Router();
const { db } = require('../config/db');
const { verifyToken, requireAdmin, requireAdminOrPermission } = require('../middleware/auth');
const { normalizeMethod, syncHistoricalTransactionsToDrawer, getCashDrawerAndSafeBalances, executeApprovedSafeTransfer } = require('../utils/cashDrawerHelper');

const requirePartnersAccess = requireAdminOrPermission('partners-accounts');

// Helper: ensure primary admin exists as Project Owner & First Partner
async function ensureOwnerPartner() {
  try {
    const primaryAdmin = await db.getAsync("SELECT id, name, phone FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1");
    if (!primaryAdmin) return;
    const existingOwner = await db.getAsync(
      "SELECT id FROM partners WHERE is_owner = 1 OR user_id = ? ORDER BY id ASC LIMIT 1",
      [primaryAdmin.id]
    );
    if (existingOwner) return;

    const allPartners = await db.allAsync("SELECT id, name, share_percentage FROM partners ORDER BY id ASC");
    const matched = allPartners.find(
      p => p.name && primaryAdmin.name && p.name.trim().toLowerCase() === primaryAdmin.name.trim().toLowerCase()
    );
    if (matched) {
      await db.runAsync("UPDATE partners SET is_owner = 1, user_id = ? WHERE id = ?", [primaryAdmin.id, matched.id]);
    } else {
      const allocatedShare = allPartners.reduce((sum, p) => sum + (Number(p.share_percentage) || 0), 0);
      const ownerShare = allPartners.length === 0 ? 100 : Math.max(0, Math.round((100 - allocatedShare) * 100) / 100);
      await db.runAsync(
        `INSERT INTO partners (name, phone, share_percentage, initial_capital, current_balance, notes, is_owner, user_id)
         VALUES (?, ?, ?, 0, 0, ?, 1, ?)`,
        [primaryAdmin.name || 'المدير العام (المالك)', primaryAdmin.phone || '', ownerShare, 'مالك المشروع والشريك الأول', primaryAdmin.id]
      );
    }
  } catch (e) {}
}

// 1. GET /api/partners - List all partners with financial metrics (Owner ALWAYS first)
router.get('/', verifyToken, requirePartnersAccess, async (req, res) => {
  try {
    await ensureOwnerPartner();
    const partners = await db.allAsync(`
      SELECT 
        p.*,
        COALESCE((SELECT SUM(amount) FROM partner_transactions WHERE partner_id = p.id AND type = 'capital_deposit'), 0) as total_capital_deposits,
        COALESCE((SELECT SUM(amount) FROM partner_transactions WHERE partner_id = p.id AND type = 'withdrawal'), 0) as total_withdrawals,
        COALESCE((SELECT SUM(amount) FROM partner_transactions WHERE partner_id = p.id AND type = 'profit_distribution'), 0) as total_profit_distributions,
        (SELECT COUNT(*) FROM partner_transactions WHERE partner_id = p.id) as transactions_count
      FROM partners p
      ORDER BY COALESCE(p.is_owner, 0) DESC, p.id ASC
    `);

    res.json({
      success: true,
      partners
    });
  } catch (error) {
    console.error('Error fetching partners:', error);
    res.status(500).json({ success: false, message: 'فشل في استرجاع بيانات الشركاء' });
  }
});

// 2. POST /api/partners - Add new partner
router.post('/', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { name, phone, share_percentage, initial_capital, notes } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'اسم الشريك مطلوب' });
    }

    const sharePct = parseFloat(share_percentage);
    const parsedShare = Number.isFinite(sharePct) ? sharePct : 0;
    const capital = parseFloat(initial_capital);
    const parsedCapital = Number.isFinite(capital) ? capital : 0;

    if (parsedShare < 0 || parsedShare > 100) {
      return res.status(400).json({ success: false, message: 'نسبة الشراكة يجب أن تكون بين 0 و 100%' });
    }
    if (parsedCapital < 0) {
      return res.status(400).json({ success: false, message: 'رأس المال المبدئي لا يمكن أن يكون سالباً' });
    }

    // Validate total share percentages don't exceed 100%
    const currentShares = await db.getAsync("SELECT COALESCE(SUM(share_percentage), 0) as total_share FROM partners");
    if ((currentShares.total_share + parsedShare) > 100.01) {
      return res.status(400).json({ 
        success: false, 
        message: `مجموع نسب الشراكة سيتجاوز 100% (المتاح حالياً: ${Math.max(0, 100 - currentShares.total_share).toFixed(2)}%). يرجى تعديل نسبة مالك المشروع أو الشركاء أولاً لتوفير حصة.` 
      });
    }

    const newPartnerId = await db.runInTransaction(async (tx) => {
      const result = await tx.runAsync(
        `INSERT INTO partners (name, phone, share_percentage, initial_capital, current_balance, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [name.trim(), phone || '', parsedShare, parsedCapital, parsedCapital, notes || '']
      );

      const insertedId = result.lastID;

      if (parsedCapital > 0) {
        await tx.runAsync(
          `INSERT INTO partner_transactions (partner_id, type, amount, payment_method, notes)
           VALUES (?, 'capital_deposit', ?, 'cash', 'رأس المال المبدئي عند التأسيس')`,
          [insertedId, parsedCapital]
        );
      }
      return insertedId;
    });

    res.status(201).json({
      success: true,
      message: 'تم إضافة الشريك بنجاح',
      partner_id: newPartnerId
    });
  } catch (error) {
    console.error('Error adding partner:', error);
    res.status(500).json({ success: false, message: 'فشل في إضافة الشريك' });
  }
});

// 7. GET /api/partners/overview/hub - Executive Financial Hub linking all business accounts
router.get('/overview/hub', verifyToken, requirePartnersAccess, async (req, res) => {
  try {
    // A. Inflows (non-split invoices + per-channel split invoice_payments)
    const invoiceInflows = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(paid_amount) as total
      FROM invoices
      WHERE COALESCE(payment_method, 'cash') != 'split'
      GROUP BY method
    `);
    const splitInvoiceInflows = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(amount) as total
      FROM invoice_payments
      GROUP BY method
    `);
    const customerInflows = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(amount) as total
      FROM customer_payments
      GROUP BY method
    `);
    const partnerInflows = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(amount) as total
      FROM partner_transactions
      WHERE type = 'capital_deposit'
      GROUP BY method
    `);

    // B. Outflows
    const purchaseOutflows = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(paid_amount) as total
      FROM purchases
      GROUP BY method
    `);
    const supplierOutflows = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(amount) as total
      FROM supplier_payments
      GROUP BY method
    `);
    const returnOutflows = await db.allAsync(`
      SELECT COALESCE(refund_method, 'cash') as method, SUM(total_refund_amount) as total
      FROM returns
      GROUP BY method
    `);
    const partnerOutflows = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(amount) as total
      FROM partner_transactions
      WHERE type = 'withdrawal'
      GROUP BY method
    `);

    const treasury = {
      cash: 0,
      instapay: 0,
      vodafone_cash: 0,
      bank: 0,
      total_liquid_funds: 0
    };

    const normalizeMethod = (m) => {
      const lower = (m || '').toLowerCase();
      if (lower.includes('instapay')) return 'instapay';
      if (lower.includes('vodafone') || lower.includes('wallet')) return 'vodafone_cash';
      if (lower.includes('bank') || lower.includes('card') || lower.includes('check')) return 'bank';
      return 'cash';
    };

    [...invoiceInflows, ...splitInvoiceInflows, ...customerInflows, ...partnerInflows].forEach(row => {
      const m = normalizeMethod(row.method);
      treasury[m] = (treasury[m] || 0) + (row.total || 0);
    });

    [...purchaseOutflows, ...supplierOutflows, ...returnOutflows, ...partnerOutflows].forEach(row => {
      const m = normalizeMethod(row.method);
      treasury[m] = (treasury[m] || 0) - (row.total || 0);
    });

    treasury.total_liquid_funds = treasury.cash + treasury.instapay + treasury.vodafone_cash + treasury.bank;

    // C. Customer Receivables
    const customerStats = await db.getAsync(`
      SELECT 
        COUNT(*) as total_customers_with_debt,
        COALESCE(SUM(balance), 0) as total_receivables
      FROM customers
      WHERE balance > 0
    `);

    // D. Supplier Payables
    const supplierStats = await db.getAsync(`
      SELECT 
        COUNT(*) as total_suppliers_with_debt,
        COALESCE(SUM(balance), 0) as total_payables
      FROM suppliers
      WHERE balance > 0
    `);

    // E. Inventory Valuation
    const inventoryValuation = await db.getAsync(`
      SELECT 
        COUNT(*) as total_products,
        COALESCE(SUM(stock_quantity), 0) as main_stock_units,
        COALESCE(SUM(side_stock_quantity), 0) as side_stock_units,
        COALESCE(SUM(stock_quantity * purchase_price), 0) as main_cost_valuation,
        COALESCE(SUM(side_stock_quantity * purchase_price), 0) as side_cost_valuation,
        COALESCE(SUM(stock_quantity * unit_price), 0) as main_retail_valuation,
        COALESCE(SUM(side_stock_quantity * unit_price), 0) as side_retail_valuation
      FROM products
      WHERE item_type = 'product'
    `);

    const totalInventoryCost = (inventoryValuation.main_cost_valuation || 0) + (inventoryValuation.side_cost_valuation || 0);
    const totalInventoryRetail = (inventoryValuation.main_retail_valuation || 0) + (inventoryValuation.side_retail_valuation || 0);
    const totalInventoryUnits = (inventoryValuation.main_stock_units || 0) + (inventoryValuation.side_stock_units || 0);

    // F. Pending Reps in Active Trips
    const pendingRepCash = await db.getAsync(`
      SELECT 
        COUNT(*) as active_trips_count,
        COALESCE(SUM(cash_collected), 0) as collected_in_trips,
        COALESCE(SUM(total_sales_amount), 0) as trip_sales
      FROM trips
      WHERE status = 'in_progress'
    `);

    // G. Net Business Equity
    const totalLiquid = treasury.total_liquid_funds;
    const totalReceivables = customerStats.total_receivables || 0;
    const totalPayables = supplierStats.total_payables || 0;
    const netEquity = totalLiquid + totalReceivables + totalInventoryCost - totalPayables;

    // H. Partners List & Calculated Shares (Owner ALWAYS first)
    await ensureOwnerPartner();
    const partnersList = await db.allAsync(`
      SELECT 
        id, name, phone, share_percentage, initial_capital, current_balance, notes, is_owner, user_id, created_at
      FROM partners
      ORDER BY COALESCE(is_owner, 0) DESC, id ASC
    `);

    const partnersWithShares = partnersList.map(p => {
      const shareValue = (netEquity * (p.share_percentage || 0)) / 100;
      return {
        ...p,
        estimated_share_value: Math.round(shareValue * 100) / 100
      };
    });

    const totalCapital = partnersList.reduce((acc, p) => acc + (p.initial_capital || 0), 0);
    const totalPartnerBalances = partnersList.reduce((acc, p) => acc + (p.current_balance || 0), 0);
    const totalSharePercentage = partnersList.reduce((acc, p) => acc + (p.share_percentage || 0), 0);

    res.json({
      success: true,
      hub: {
        treasury,
        receivables: {
          count: customerStats.total_customers_with_debt,
          total: totalReceivables
        },
        payables: {
          count: supplierStats.total_suppliers_with_debt,
          total: totalPayables
        },
        inventory: {
          products_count: inventoryValuation.total_products,
          total_units: totalInventoryUnits,
          main_stock_units: inventoryValuation.main_stock_units || 0,
          side_stock_units: inventoryValuation.side_stock_units || 0,
          main_cost_valuation: inventoryValuation.main_cost_valuation || 0,
          side_cost_valuation: inventoryValuation.side_cost_valuation || 0,
          main_retail_valuation: inventoryValuation.main_retail_valuation || 0,
          side_retail_valuation: inventoryValuation.side_retail_valuation || 0,
          total_cost_valuation: totalInventoryCost,
          total_retail_valuation: totalInventoryRetail,
          potential_profit_margin: totalInventoryRetail - totalInventoryCost
        },
        pending_trips: {
          count: pendingRepCash.active_trips_count,
          collected: pendingRepCash.collected_in_trips,
          sales: pendingRepCash.trip_sales
        },
        net_equity: {
          total: netEquity,
          formula_components: {
            liquid_funds: totalLiquid,
            customer_receivables: totalReceivables,
            inventory_cost: totalInventoryCost,
            supplier_payables: totalPayables
          }
        },
        partners: {
          count: partnersList.length,
          total_capital: totalCapital,
          total_balances: totalPartnerBalances,
          total_share_percentage: totalSharePercentage,
          list: partnersWithShares
        }
      }
    });
  } catch (error) {
    console.error('Error fetching partners hub overview:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج بيانات المركز المالي والحسابات' });
  }
});

// -------------------------------------------------------------
// CASH DRAWER & MAIN SAFE SYSTEM (دفتر يومية الدرج والخزنة الرئيسية)
// -------------------------------------------------------------

// 8. GET /api/partners/drawer-hub - Summary of Drawer, Safe, and Today's flows
router.get('/drawer-hub', verifyToken, requirePartnersAccess, async (req, res) => {
  try {
    const hub = await getCashDrawerAndSafeBalances();
    res.json({
      success: true,
      ...hub
    });
  } catch (error) {
    console.error('Error fetching drawer hub:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب بيانات الدرج والخزنة الرئيسية' });
  }
});

// 8.1 GET /api/partners/expenses-hub - Full breakdown of Expenses, Employee Advances & Salary Settlements
router.get('/expenses-hub', verifyToken, requireAdminOrPermission('expenses', 'partners-accounts'), async (req, res) => {
  try {
    const { start_date, end_date } = req.query;
    const canViewPayroll = req.user.role === 'admin' ||
      (Array.isArray(req.user.permissions) && (req.user.permissions.includes('employees') || req.user.permissions.includes('partners-accounts')));
    await syncHistoricalTransactionsToDrawer();

    let dateExpenseClause = '';
    let dateAdvanceClause = '';
    let dateSalaryClause = '';
    const dateParams = [];

    if (start_date && end_date) {
      dateExpenseClause = ' AND date(e.expense_date) >= date(?) AND date(e.expense_date) <= date(?)';
      dateAdvanceClause = ' AND date(ea.advance_date) >= date(?) AND date(ea.advance_date) <= date(?)';
      dateSalaryClause = ' AND date(es.payment_date) >= date(?) AND date(es.payment_date) <= date(?)';
      dateParams.push(start_date, end_date);
    } else if (start_date) {
      dateExpenseClause = ' AND date(e.expense_date) >= date(?)';
      dateAdvanceClause = ' AND date(ea.advance_date) >= date(?)';
      dateSalaryClause = ' AND date(es.payment_date) >= date(?)';
      dateParams.push(start_date);
    }

    // 1. General Expenses from tree
    const treeExpenses = await db.allAsync(`
      SELECT e.*, u.name as creator_name
      FROM expenses e
      LEFT JOIN users u ON e.created_by = u.id
      WHERE 1=1 ${dateExpenseClause}
      ORDER BY e.id DESC LIMIT 100
    `, dateParams);

    const expenseTotals = await db.getAsync(`
      SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
      FROM expenses e
      WHERE 1=1 ${dateExpenseClause}
    `, dateParams);

    const expensesByMethod = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(amount) as total, COUNT(*) as count
      FROM expenses e
      WHERE 1=1 ${dateExpenseClause}
      GROUP BY method
    `, dateParams);

    // 2. Employee Advances
    const employeeAdvances = await db.allAsync(`
      SELECT ea.*, e.name as employee_name, e.job_title as employee_job_title
      FROM employee_advances ea
      LEFT JOIN employees e ON ea.employee_id = e.id
      WHERE 1=1 ${dateAdvanceClause}
      ORDER BY ea.id DESC LIMIT 100
    `, dateParams);

    const advanceTotals = await db.getAsync(`
      SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
      FROM employee_advances ea
      WHERE 1=1 ${dateAdvanceClause}
    `, dateParams);

    const advancesByMethod = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(amount) as total, COUNT(*) as count
      FROM employee_advances ea
      WHERE 1=1 ${dateAdvanceClause}
      GROUP BY method
    `, dateParams);

    // 3. Salary Settlements
    const salarySettlements = await db.allAsync(`
      SELECT es.*, e.name as employee_name, e.job_title as employee_job_title
      FROM employee_salary_settlements es
      LEFT JOIN employees e ON es.employee_id = e.id
      WHERE 1=1 ${dateSalaryClause}
      ORDER BY es.id DESC LIMIT 100
    `, dateParams);

    const salaryTotals = await db.getAsync(`
      SELECT COALESCE(SUM(COALESCE(paid_amount, net_salary)), 0) as total, COUNT(*) as count
      FROM employee_salary_settlements es
      WHERE 1=1 ${dateSalaryClause}
    `, dateParams);

    const salaryByMethod = await db.allAsync(`
      SELECT COALESCE(payment_method, 'cash') as method, SUM(COALESCE(paid_amount, net_salary)) as total, COUNT(*) as count
      FROM employee_salary_settlements es
      WHERE 1=1 ${dateSalaryClause}
      GROUP BY method
    `, dateParams);

    // Combined by method
    const combinedMethods = {
      cash: 0,
      safe: 0,
      vodafone_cash: 0,
      instapay: 0,
      bank: 0
    };

    const addMethodTotals = (rows) => {
      rows.forEach(r => {
        const m = normalizeMethod(r.method);
        combinedMethods[m] = (combinedMethods[m] || 0) + (r.total || 0);
      });
    };

    addMethodTotals(expensesByMethod);
    addMethodTotals(advancesByMethod);
    addMethodTotals(salaryByMethod);

    const grandTotal = (expenseTotals?.total || 0) + (canViewPayroll ? ((advanceTotals?.total || 0) + (salaryTotals?.total || 0)) : 0);

    res.json({
      success: true,
      grand_total: grandTotal,
      combined_by_method: combinedMethods,
      tree_expenses: {
        total: expenseTotals?.total || 0,
        count: expenseTotals?.count || 0,
        by_method: expensesByMethod,
        list: treeExpenses
      },
      employee_advances: canViewPayroll
        ? {
            total: advanceTotals?.total || 0,
            count: advanceTotals?.count || 0,
            by_method: advancesByMethod,
            list: employeeAdvances
          }
        : { total: 0, count: 0, by_method: [], list: [] },
      salary_settlements: canViewPayroll
        ? {
            total: salaryTotals?.total || 0,
            count: salaryTotals?.count || 0,
            by_method: salaryByMethod,
            list: salarySettlements
          }
        : { total: 0, count: 0, by_method: [], list: [] }
    });
  } catch (error) {
    console.error('Error fetching expenses hub:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب مركز المصروفات والسلف: ' + error.message });
  }
});

// 9. GET /api/partners/drawer/transactions - Daily Cash Journal with multi-filtering
router.get('/drawer/transactions', verifyToken, requirePartnersAccess, async (req, res) => {
  try {
    const { start_date, end_date, type, method, category, search, limit = 200 } = req.query;
    await syncHistoricalTransactionsToDrawer();

    let sql = 'SELECT * FROM cash_drawer_transactions WHERE 1=1';
    const params = [];

    if (start_date) {
      sql += ' AND date(created_at, "localtime") >= date(?)';
      params.push(start_date);
    }
    if (end_date) {
      sql += ' AND date(created_at, "localtime") <= date(?)';
      params.push(end_date);
    }
    if (type && type !== 'all') {
      sql += ' AND transaction_type = ?';
      params.push(type);
    }
    if (method && method !== 'all') {
      sql += ' AND payment_method = ?';
      params.push(method);
    }
    if (category && category !== 'all') {
      sql += ' AND category = ?';
      params.push(category);
    }
    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      sql += ' AND (transaction_number LIKE ? OR user_name LIKE ? OR notes LIKE ? OR reference_id LIKE ?)';
      params.push(q, q, q, q);
    }

    sql += ' ORDER BY id DESC LIMIT ?';
    params.push(Number(limit) || 200);

    const transactions = await db.allAsync(sql, params);

    // Compute totals for this filtered view
    let totalInflow = 0;
    let totalOutflow = 0;
    transactions.forEach(t => {
      if (t.transaction_type === 'inflow') totalInflow += Number(t.amount) || 0;
      else if (t.transaction_type === 'outflow') totalOutflow += Number(t.amount) || 0;
    });

    res.json({
      success: true,
      transactions,
      totals: {
        total_inflow: totalInflow,
        total_outflow: totalOutflow,
        net_balance: totalInflow - totalOutflow,
        count: transactions.length
      }
    });
  } catch (error) {
    console.error('Error fetching cash drawer journal:', error);
    res.status(500).json({ success: false, message: 'فشل في استخراج حركات دفتر اليومية' });
  }
});

// 10. POST /api/partners/transfers - Create transfer between Drawer and Safe
router.post('/transfers', verifyToken, requirePartnersAccess, async (req, res) => {
  try {
    const { transfer_direction, amount, payment_method = 'cash', notes = '' } = req.body;

    if (!transfer_direction || !['drawer_to_safe', 'safe_to_drawer'].includes(transfer_direction)) {
      return res.status(400).json({ success: false, message: 'اتجاه التحويل غير صالح (يجب أن يكون من الدرج للخزنة أو العكس)' });
    }

    const transferAmount = parseFloat(amount);
    if (!Number.isFinite(transferAmount) || transferAmount <= 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال مبلغ تحويل صحيح أكبر من الصفر' });
    }

    const user = await db.getAsync('SELECT name, role FROM users WHERE id = ?', [req.user.id]);
    const userName = user?.name || req.user.username;
    const isAdmin = req.user.role === 'admin';

    // Verify sufficient balance
    const currentHub = await getCashDrawerAndSafeBalances();
    if (transfer_direction === 'drawer_to_safe' && currentHub.drawer.current_balance < transferAmount) {
      return res.status(400).json({
        success: false,
        message: `رصيد الدرج الحالي (${currentHub.drawer.current_balance.toLocaleString()} ج.م) لا يكفي لتحويل مبلغ (${transferAmount.toLocaleString()} ج.م)`
      });
    }
    if (transfer_direction === 'safe_to_drawer' && currentHub.safe.current_balance < transferAmount) {
      return res.status(400).json({
        success: false,
        message: `رصيد الخزنة الرئيسية الحالي (${currentHub.safe.current_balance.toLocaleString()} ج.م) لا يكفي لصرف عهدة بمبلغ (${transferAmount.toLocaleString()} ج.م)`
      });
    }

    const transferNum = 'TRF-' + Date.now();

    if (isAdmin) {
      // 1. Insert pending transfer then execute atomically inside executeApprovedSafeTransfer
      const result = await db.runAsync(`
        INSERT INTO safe_transfers
        (transfer_number, transfer_direction, amount, payment_method, requested_by_id, requested_by_name, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
      `, [
        transferNum,
        transfer_direction,
        transferAmount,
        normalizeMethod(payment_method),
        req.user.id,
        userName,
        notes || 'تحويل مباشر معتمد من المدير العام'
      ]);

      const transferId = result.lastID;
      await executeApprovedSafeTransfer({
        transferId,
        approvedAmount: transferAmount,
        adminId: req.user.id,
        adminName: userName,
        adminNotes: 'تحويل مباشر من لوحة الإدارة'
      });

      const io = req.app.get('io');
      if (io) {
        io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated', { transfer_id: transferId, amount: transferAmount });
        io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('safe-transfers-updated', { transfer_id: transferId });
      }

      return res.status(201).json({
        success: true,
        message: `تم تنفيذ التحويل بنجاح بقيمة ${transferAmount.toLocaleString()} ج.م وتحديث رصيد الدرج والخزنة الرئيسية فوراً.`,
        transfer_id: transferId
      });
    } else {
      // 2. Non-Admin: Requires Manager Approval!
      const result = await db.runAsync(`
        INSERT INTO safe_transfers
        (transfer_number, transfer_direction, amount, payment_method, requested_by_id, requested_by_name, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
      `, [
        transferNum,
        transfer_direction,
        transferAmount,
        normalizeMethod(payment_method),
        req.user.id,
        userName,
        notes || ''
      ]);

      const transferId = result.lastID;
      const titleDesc = transfer_direction === 'drawer_to_safe'
        ? `طلب توريد نقدية من الدرج إلى الخزنة بقيمة ${transferAmount.toLocaleString()} ج.م`
        : `طلب صرف عهدة نقدية من الخزنة إلى الدرج بقيمة ${transferAmount.toLocaleString()} ج.م`;

      const reqRes = await db.runAsync(`
        INSERT INTO manager_action_requests
        (user_id, user_name, user_role, action_type, resource_name, resource_id, resource_title, reason, status, old_values, new_values)
        VALUES (?, ?, ?, 'cash_transfer', 'safe_transfer', ?, ?, ?, 'pending', ?, ?)
      `, [
        req.user.id,
        userName,
        user?.role || 'cashier',
        String(transferId),
        titleDesc,
        notes || '',
        JSON.stringify({ direction: transfer_direction, amount: transferAmount, payment_method }),
        JSON.stringify({ requested_by: userName, requested_at: new Date().toISOString() })
      ]);

      const actionRequestId = reqRes.lastID;
      await db.runAsync('UPDATE safe_transfers SET action_request_id = ? WHERE id = ?', [actionRequestId, transferId]);

      const io = req.app.get('io');
      if (io) {
        const payload = {
          id: actionRequestId,
          user_id: req.user.id,
          user_name: userName,
          user_role: user?.role || 'cashier',
          action_type: 'cash_transfer',
          resource_name: 'safe_transfer',
          resource_id: String(transferId),
          resource_title: titleDesc,
          reason: notes || '',
          status: 'pending',
          created_at: new Date().toISOString()
        };
        io.to('role:admin').emit('manager-action-request', payload);
        io.to('role:admin').emit('action-request-new', payload);
      }

      return res.status(201).json({
        success: true,
        pending_approval: true,
        message: 'تم إرسال طلب التحويل للمدير العام بنجاح. لا يتم خصم أو إضافة المبلغ إلا بعد موافقة الإدارة العليا.',
        transfer_id: transferId,
        request_id: actionRequestId
      });
    }
  } catch (error) {
    console.error('Error creating safe transfer:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'فشل في إنشاء طلب التحويل' });
  }
});

// 11. POST /api/partners/transfers/:id/respond - Manager responds to pending transfer
router.post('/transfers/:id/respond', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { action, admin_notes, modified_amount } = req.body; // 'approve' | 'reject' | 'modify'

    const transfer = await db.getAsync('SELECT * FROM safe_transfers WHERE id = ?', [id]);
    if (!transfer) {
      return res.status(404).json({ success: false, message: 'طلب التحويل غير موجود' });
    }
    if (transfer.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'تم اتخاذ قرار في هذا الطلب مسبقاً' });
    }

    const admin = await db.getAsync('SELECT name FROM users WHERE id = ?', [req.user.id]);
    const adminName = admin?.name || 'المدير العام';

    if (action === 'approve') {
      const ok = await executeApprovedSafeTransfer({
        transferId: Number(id),
        adminId: req.user.id,
        adminName,
        adminNotes: admin_notes
      });
      if (!ok) {
        return res.status(409).json({ success: false, message: 'تم اتخاذ قرار في هذا الطلب مسبقاً' });
      }
    } else if (action === 'modify') {
      const modAmt = parseFloat(modified_amount);
      if (!Number.isFinite(modAmt) || modAmt <= 0) {
        return res.status(400).json({ success: false, message: 'المبلغ المعدل غير صالح' });
      }
      const ok = await executeApprovedSafeTransfer({
        transferId: Number(id),
        approvedAmount: modAmt,
        adminId: req.user.id,
        adminName,
        adminNotes: admin_notes || `تم تعديل المبلغ إلى ${modAmt} ج.م`
      });
      if (!ok) {
        return res.status(409).json({ success: false, message: 'تم اتخاذ قرار في هذا الطلب مسبقاً' });
      }
    } else if (action === 'reject') {
      await db.runInTransaction(async (tx) => {
        const upd = await tx.runAsync(`
          UPDATE safe_transfers 
          SET status = 'rejected', rejection_reason = ?, approved_by_id = ?, approved_by_name = ?, resolved_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `, [admin_notes || 'تم رفض التحويل من قبل الإدارة', req.user.id, adminName, id]);
        if (!upd || upd.changes !== 1) {
          const err = new Error('تم اتخاذ قرار في هذا الطلب مسبقاً');
          err.status = 409;
          throw err;
        }

        if (transfer.action_request_id) {
          await tx.runAsync(`
            UPDATE manager_action_requests 
            SET status = 'rejected', admin_id = ?, admin_name = ?, admin_notes = ?, resolved_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'pending'
          `, [req.user.id, adminName, admin_notes || 'تم الرفض من قبل المدير', transfer.action_request_id]);
        }
      });
    } else {
      return res.status(400).json({ success: false, message: 'إجراء غير صالح' });
    }

    const io = req.app.get('io');
    if (io) {
      io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('cash-drawer-updated', { transfer_id: id });
      io.to('role:admin').to('perm:partners-accounts').to('perm:expenses').emit('safe-transfers-updated', { transfer_id: id });
      if (transfer.action_request_id) {
        io.to('role:admin').to(`user:${transfer.requested_by_id}`).emit('manager-action-request-resolved', { id: transfer.action_request_id, status: action === 'reject' ? 'rejected' : 'approved' });
      }
    }

    res.json({
      success: true,
      message: action === 'reject' ? 'تم رفض طلب التحويل' : 'تم اعتماد وتنفيذ التحويل بنجاح وتحديث الأرصدة'
    });
  } catch (error) {
    console.error('Error responding to safe transfer:', error);
    res.status(500).json({ success: false, message: 'فشل في تسجيل قرار التحويل: ' + error.message });
  }
});

// 12. GET /api/partners/transfers - List transfers history
router.get('/transfers', verifyToken, requirePartnersAccess, async (req, res) => {
  try {
    const { status, limit = 100 } = req.query;
    let sql = 'SELECT * FROM safe_transfers WHERE 1=1';
    const params = [];
    if (status && status !== 'all') {
      sql += ' AND status = ?';
      params.push(status);
    }
    sql += ' ORDER BY id DESC LIMIT ?';
    params.push(Number(limit) || 100);

    const transfers = await db.allAsync(sql, params);
    res.json({ success: true, transfers });
  } catch (error) {
    console.error('Error fetching safe transfers:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب سجل التحويلات' });
  }
});

// 13. POST /api/partners/drawer/manual-entry - Admin direct manual deposit or withdrawal from Drawer
router.post('/drawer/manual-entry', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { transaction_type, amount, payment_method = 'cash', notes = '' } = req.body;
    if (!transaction_type || !['inflow', 'outflow'].includes(transaction_type)) {
      return res.status(400).json({ success: false, message: 'نوع الحركة غير صالح (يجب أن يكون إيداع أو سحب)' });
    }
    const val = parseFloat(amount);
    if (isNaN(val) || val <= 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال مبلغ صحيح' });
    }

    const user = await db.getAsync('SELECT name FROM users WHERE id = ?', [req.user.id]);
    const adminName = user?.name || 'المدير العام';
    const txNum = 'JRN-MAN-' + Date.now();
    const cat = transaction_type === 'inflow' ? 'direct_deposit' : 'direct_withdrawal';

    await db.runAsync(`
      INSERT INTO cash_drawer_transactions
      (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?)
    `, [
      txNum,
      transaction_type,
      cat,
      val,
      normalizeMethod(payment_method),
      req.user.id,
      adminName,
      notes || (transaction_type === 'inflow' ? 'إيداع نقدي مباشر بالدرج' : 'سحب نقدي مباشر من الدرج')
    ]);

    const io = req.app.get('io');
    if (io) {
      io.emit('cash-drawer-updated', { type: transaction_type, amount: val });
    }

    res.status(201).json({
      success: true,
      message: 'تم تسجيل الحركة اليدوية بالدرج بنجاح وتحديث الرصيد'
    });
  } catch (error) {
    console.error('Error recording manual drawer entry:', error);
    res.status(500).json({ success: false, message: 'فشل في تسجيل الحركة بالدرج' });
  }
});

// 14. POST /api/partners/safe/adjust - Admin adjusts Main Safe balance
router.post('/safe/adjust', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { new_balance, notes = '' } = req.body;
    const balanceVal = parseFloat(new_balance);
    if (isNaN(balanceVal) || balanceVal < 0) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال رصيد صحيح للخزنة' });
    }

    await db.runAsync(`
      UPDATE main_safe
      SET balance = ?, cash_balance = ?, notes = ?, last_updated = CURRENT_TIMESTAMP
      WHERE id = 1
    `, [balanceVal, balanceVal, notes || 'تسوية رصيد الخزنة الرئيسية من قبل المدير']);

    const io = req.app.get('io');
    if (io) {
      io.emit('cash-drawer-updated', { safe_updated: true });
    }

    res.json({
      success: true,
      message: `تم ضبط رصيد الخزنة الرئيسية إلى ${balanceVal.toLocaleString()} ج.م بنجاح`
    });
  } catch (error) {
    console.error('Error adjusting safe balance:', error);
    res.status(500).json({ success: false, message: 'فشل في ضبط رصيد الخزنة' });
  }
});




// 3. PUT /api/partners/:id - Update partner info
router.put('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, share_percentage, notes } = req.body;

    const partner = await db.getAsync('SELECT * FROM partners WHERE id = ?', [id]);
    if (!partner) {
      return res.status(404).json({ success: false, message: 'الشريك غير موجود' });
    }

    const sharePct = parseFloat(share_percentage);
    if (!Number.isFinite(sharePct) || sharePct < 0 || sharePct > 100) {
      return res.status(400).json({ success: false, message: 'نسبة الشراكة يجب أن تكون بين 0 و 100%' });
    }
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'اسم الشريك مطلوب' });
    }
    const otherShares = await db.getAsync('SELECT COALESCE(SUM(share_percentage), 0) as total_share FROM partners WHERE id != ?', [id]);
    if ((otherShares.total_share + sharePct) > 100.01) {
      return res.status(400).json({ 
        success: false, 
        message: `مجموع نسب الشراكة سيتجاوز 100% (المتاح لهذا الشريك: ${(100 - otherShares.total_share).toFixed(2)}%)` 
      });
    }

    await db.runAsync(
      `UPDATE partners 
       SET name = ?, phone = ?, share_percentage = ?, notes = ?
       WHERE id = ?`,
      [String(name).trim(), phone || '', sharePct, notes || '', id]
    );

    res.json({ success: true, message: 'تم تحديث بيانات الشريك بنجاح' });
  } catch (error) {
    console.error('Error updating partner:', error);
    res.status(500).json({ success: false, message: 'فشل في تحديث بيانات الشريك' });
  }
});

// 4. DELETE /api/partners/:id - Delete partner
router.delete('/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const partner = await db.getAsync('SELECT * FROM partners WHERE id = ?', [id]);
    if (!partner) {
      return res.status(404).json({ success: false, message: 'الشريك غير موجود' });
    }
    if (Number(partner.is_owner) === 1) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكن حذف مالك المشروع والشريك الأول. يمكنك تعديل بياناته أو نسبة الشراكة بدلاً من الحذف.'
      });
    }

    const txCount = await db.getAsync('SELECT COUNT(*) as count FROM partner_transactions WHERE partner_id = ?', [id]);
    if (txCount.count > 1) {
      return res.status(400).json({ 
        success: false, 
        message: 'لا يمكن حذف الشريك لوجود حركات مالية مسجلة باسمه. يمكنك تصفير رصيده بدلاً من الحذف.' 
      });
    }

    await db.runAsync('DELETE FROM partner_transactions WHERE partner_id = ?', [id]);
    await db.runAsync('DELETE FROM partners WHERE id = ?', [id]);

    res.json({ success: true, message: 'تم حذف الشريك بنجاح' });
  } catch (error) {
    console.error('Error deleting partner:', error);
    res.status(500).json({ success: false, message: 'فشل في حذف الشريك' });
  }
});

// 5. POST /api/partners/:id/transactions - Record partner transaction
router.post('/:id/transactions', verifyToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { type, amount, payment_method, notes } = req.body;

    const partner = await db.getAsync('SELECT * FROM partners WHERE id = ?', [id]);
    if (!partner) {
      return res.status(404).json({ success: false, message: 'الشريك غير موجود' });
    }

    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ success: false, message: 'المبلغ يجب أن يكون أكبر من صفر' });
    }

    if (!['capital_deposit', 'withdrawal', 'profit_distribution'].includes(type)) {
      return res.status(400).json({ success: false, message: 'نوع الحركة غير صالح' });
    }

    const payMethod = payment_method || 'cash';
    const balanceDelta = type === 'withdrawal' ? -parsedAmount : parsedAmount;

    const updatedBalance = await db.runInTransaction(async (tx) => {
      if (type === 'withdrawal') {
        const upd = await tx.runAsync(
          `UPDATE partners SET current_balance = current_balance - ? WHERE id = ? AND COALESCE(current_balance, 0) >= ?`,
          [parsedAmount, id, parsedAmount]
        );
        if (!upd || upd.changes !== 1) {
          const err = new Error('رصيد الشريك الحالي غير كافٍ لإتمام السحب');
          err.status = 400;
          throw err;
        }
      } else {
        await tx.runAsync(
          `UPDATE partners SET current_balance = COALESCE(current_balance, 0) + ? WHERE id = ?`,
          [balanceDelta, id]
        );
      }

      await tx.runAsync(
        `INSERT INTO partner_transactions (partner_id, type, amount, payment_method, notes)
         VALUES (?, ?, ?, ?, ?)`,
        [id, type, parsedAmount, payMethod, notes || '']
      );

      const refreshed = await tx.getAsync('SELECT current_balance FROM partners WHERE id = ?', [id]);
      return Number(refreshed?.current_balance || 0);
    });

    res.status(201).json({
      success: true,
      message: 'تم تسجيل الحركة المالية للشريك بنجاح',
      current_balance: updatedBalance
    });
  } catch (error) {
    console.error('Error recording partner transaction:', error);
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'فشل في تسجيل الحركة' });
  }
});

// 6. GET /api/partners/:id/transactions - Partner statement of account
router.get('/:id/transactions', verifyToken, requirePartnersAccess, async (req, res) => {
  try {
    const { id } = req.params;
    const partner = await db.getAsync('SELECT * FROM partners WHERE id = ?', [id]);
    if (!partner) {
      return res.status(404).json({ success: false, message: 'الشريك غير موجود' });
    }
    if (Number(partner.is_owner) === 1) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكن حذف مالك المشروع والشريك الأول. يمكنك تعديل بياناته أو نسبة الشراكة بدلاً من الحذف.'
      });
    }

    const transactions = await db.allAsync(
      `SELECT * FROM partner_transactions WHERE partner_id = ? ORDER BY id DESC`,
      [id]
    );

    res.json({
      success: true,
      partner,
      transactions
    });
  } catch (error) {
    console.error('Error fetching partner transactions:', error);
    res.status(500).json({ success: false, message: 'فشل في جلب كشف حساب الشريك' });
  }
});



module.exports = router;

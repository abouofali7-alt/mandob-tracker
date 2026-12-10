const { db } = require('../config/db');

function normalizeMethod(m) {
  const lower = (m || '').toLowerCase();
  if (lower.includes('safe') || lower.includes('خزن')) return 'safe';
  if (lower.includes('instapay') || lower.includes('انستا')) return 'instapay';
  if (lower.includes('vodafone') || lower.includes('wallet') || lower.includes('فودافون') || lower.includes('محفظ')) return 'vodafone_cash';
  if (lower.includes('bank') || lower.includes('card') || lower.includes('check') || lower.includes('visa') || lower.includes('بنك')) return 'bank';
  return 'cash';
}

/**
 * Syncs any unlogged invoices, expenses, returns, and customer payments into cash_drawer_transactions
 * ensuring complete historical accuracy for the Daily Journal.
 */
async function syncHistoricalTransactionsToDrawer() {
  try {
    // 1. Sync Invoices (Sales)
    const unsyncedInvoices = await db.allAsync(`
      SELECT i.*, u.name as cashier_name, c.name as customer_name,
             COALESCE((SELECT SUM(cp.amount) FROM customer_payments cp WHERE cp.invoice_id = i.id), 0) AS linked_paid
      FROM invoices i
      LEFT JOIN users u ON i.rep_id = u.id
      LEFT JOIN customers c ON i.customer_id = c.id
      WHERE i.paid_amount > 0 
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'invoice' AND cdt.reference_id = CAST(i.id AS TEXT)
        )
    `);

    for (const inv of unsyncedInvoices) {
      // Only the part of paid_amount that was NOT collected later through customer_payments
      // is the invoice's own drawer movement; those collections are synced in step 4.
      const residual = Math.round(Math.max(0, Number(inv.paid_amount || 0) - Number(inv.linked_paid || 0)) * 100) / 100;
      if (residual <= 0.009) continue;

      let splitLegs = [];
      if (inv.payment_method === 'split') {
        try {
          const parsed = typeof inv.payment_breakdown === 'string'
            ? JSON.parse(inv.payment_breakdown)
            : inv.payment_breakdown;
          if (Array.isArray(parsed)) {
            splitLegs = parsed.filter(l => l && Number(l.amount) > 0);
          }
        } catch (_) {}
        if (splitLegs.length === 0) {
          const rows = await db.allAsync('SELECT payment_method as method, amount FROM invoice_payments WHERE invoice_id = ?', [inv.id]);
          splitLegs = (rows || []).filter(r => Number(r.amount) > 0);
        }

        // Part of the money may have arrived later through customer_payments: scale the
        // original legs down so they sum to the residual instead of double counting it.
        const legsTotal = splitLegs.reduce((s, l) => s + (Number(l.amount) || 0), 0);
        if (legsTotal > 0 && Math.abs(legsTotal - residual) > 0.01) {
          let allocated = 0;
          splitLegs = splitLegs.map((l, idx) => {
            const isLast = idx === splitLegs.length - 1;
            const amount = isLast
              ? Math.round((residual - allocated) * 100) / 100
              : Math.round((Number(l.amount) || 0) * (residual / legsTotal) * 100) / 100;
            allocated = Math.round((allocated + amount) * 100) / 100;
            return { ...l, amount };
          }).filter(l => Number(l.amount) > 0);
        }
      }

      if (splitLegs.length > 0) {
        const methodLabels = {
          cash: 'نقدي',
          vodafone_cash: 'محفظة',
          instapay: 'إنستاباي',
          bank: 'بنكي'
        };
        for (let idx = 0; idx < splitLegs.length; idx++) {
          const leg = splitLegs[idx];
          const legMethod = normalizeMethod(leg.method);
          const legAmt = Math.round((Number(leg.amount) || 0) * 100) / 100;
          if (legAmt <= 0) continue;
          const txNum = `JRN-INV-${inv.invoice_number || inv.id}-${legMethod}-${idx + 1}`;
          await db.runAsync(`
            INSERT INTO cash_drawer_transactions
            (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
            VALUES (?, 'inflow', 'sale', ?, ?, ?, ?, 'invoice', ?, ?, ?)
          `, [
            txNum,
            legAmt,
            legMethod,
            inv.rep_id || null,
            inv.cashier_name || 'كاشير المبيعات',
            String(inv.id),
            `مبيعات فاتورة رقم #${inv.invoice_number || inv.id}${inv.customer_name ? ` - العميل: ${inv.customer_name}` : ''} (${methodLabels[legMethod] || legMethod} ضمن دفع متعدد)`,
            inv.created_at || new Date().toISOString()
          ]);
        }
      } else {
        const txNum = 'JRN-INV-' + (inv.invoice_number || inv.id);
        await db.runAsync(`
          INSERT INTO cash_drawer_transactions
          (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
          VALUES (?, 'inflow', 'sale', ?, ?, ?, ?, 'invoice', ?, ?, ?)
        `, [
          txNum,
          residual,
          normalizeMethod(inv.payment_method),
          inv.rep_id || null,
          inv.cashier_name || 'كاشير المبيعات',
          String(inv.id),
          `مبيعات فاتورة رقم #${inv.invoice_number || inv.id}${inv.customer_name ? ` - العميل: ${inv.customer_name}` : ''}`,
          inv.created_at || new Date().toISOString()
        ]);
      }
    }

    // 2. Sync Expenses
    const unsyncedExpenses = await db.allAsync(`
      SELECT e.*, u.name as recorder_name
      FROM expenses e
      LEFT JOIN users u ON e.created_by = u.id
      WHERE e.amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'expense' AND cdt.reference_id = CAST(e.id AS TEXT)
        )
    `);

    for (const exp of unsyncedExpenses) {
      const txNum = 'JRN-EXP-' + (exp.expense_number || exp.id);
      await db.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, 'outflow', 'expense', ?, ?, ?, ?, 'expense', ?, ?, ?)
      `, [
        txNum,
        exp.amount,
        normalizeMethod(exp.payment_method),
        exp.created_by || exp.rep_id || null,
        exp.recorder_name || 'مسؤول المصروفات',
        String(exp.id),
        `صرف مصروف: ${exp.title}${exp.beneficiary_name ? ` (${exp.beneficiary_name})` : ''}`,
        exp.expense_date ? `${exp.expense_date} 12:00:00` : (exp.created_at || new Date().toISOString())
      ]);
    }

    // 3. Sync Sales Returns (physical cash/bank refunds only; credit_deduction does not remove cash)
    const unsyncedReturns = await db.allAsync(`
      SELECT r.*, c.name as customer_name
      FROM returns r
      LEFT JOIN customers c ON r.customer_id = c.id
      WHERE r.total_refund_amount > 0
        AND COALESCE(r.refund_method, 'cash') != 'credit_deduction'
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'return' AND cdt.reference_id = CAST(r.id AS TEXT)
        )
    `);

    for (const ret of unsyncedReturns) {
      const txNum = 'JRN-RET-' + (ret.return_number || ret.id);
      await db.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, 'outflow', 'return', ?, ?, ?, ?, 'return', ?, ?, ?)
      `, [
        txNum,
        ret.total_refund_amount,
        normalizeMethod(ret.refund_method),
        null,
        'مسؤول المرتجعات',
        String(ret.id),
        `مرتجع مبيعات رقم #${ret.return_number || ret.id}${ret.customer_name ? ` - العميل: ${ret.customer_name}` : ''}`,
        ret.created_at || new Date().toISOString()
      ]);
    }

    // 4. Sync Customer Payments
    const unsyncedCustPayments = await db.allAsync(`
      SELECT cp.*, c.name as customer_name, u.name as recorder_name
      FROM customer_payments cp
      LEFT JOIN customers c ON cp.customer_id = c.id
      LEFT JOIN users u ON cp.collected_by_user_id = u.id
      WHERE cp.amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'customer_payment' AND cdt.reference_id = CAST(cp.id AS TEXT)
        )
    `);

    for (const cp of unsyncedCustPayments) {
      const txNum = 'JRN-CPAY-' + cp.id;
      await db.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, 'inflow', 'customer_payment', ?, ?, ?, ?, 'customer_payment', ?, ?, ?)
      `, [
        txNum,
        cp.amount,
        normalizeMethod(cp.payment_method),
        cp.collected_by_user_id || null,
        cp.recorder_name || 'مسؤول التحصيل',
        String(cp.id),
        `سداد دفعة حساب للعميل: ${cp.customer_name || 'عميل'}`,
        cp.created_at || new Date().toISOString()
      ]);
    }

    // 5. Sync Supplier Payments
    const unsyncedSuppPayments = await db.allAsync(`
      SELECT sp.*, s.name as supplier_name
      FROM supplier_payments sp
      LEFT JOIN suppliers s ON sp.supplier_id = s.id
      WHERE sp.amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'supplier_payment' AND cdt.reference_id = CAST(sp.id AS TEXT)
        )
    `);

    for (const sp of unsyncedSuppPayments) {
      const txNum = 'JRN-SPAY-' + sp.id;
      await db.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, 'outflow', 'supplier_payment', ?, ?, ?, ?, 'supplier_payment', ?, ?, ?)
      `, [
        txNum,
        sp.amount,
        normalizeMethod(sp.payment_method),
        null,
        'مسؤول المشتريات',
        String(sp.id),
        `سداد دفعة للمورد: ${sp.supplier_name || 'مورد'}`,
        sp.created_at || new Date().toISOString()
      ]);
    }

    // 6. Sync Partner Transactions (cash capital deposits & withdrawals only; retained profit_distribution is ledger-only)
    const unsyncedPartnerTx = await db.allAsync(`
      SELECT pt.*, p.name as partner_name
      FROM partner_transactions pt
      LEFT JOIN partners p ON pt.partner_id = p.id
      WHERE pt.amount > 0
        AND pt.type IN ('deposit', 'capital_deposit', 'withdrawal')
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'partner_tx' AND cdt.reference_id = CAST(pt.id AS TEXT)
        )
    `);

    for (const pt of unsyncedPartnerTx) {
      const isDeposit = pt.type === 'deposit' || pt.type === 'capital_deposit';
      const txNum = 'JRN-PRT-' + pt.id;
      await db.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'partner_tx', ?, ?, ?)
      `, [
        txNum,
        isDeposit ? 'inflow' : 'outflow',
        isDeposit ? 'partner_deposit' : 'partner_withdrawal',
        pt.amount,
        normalizeMethod(pt.payment_method),
        null,
        'إدارة الشركاء',
        String(pt.id),
        isDeposit ? `إيداع رأسمال الشريك: ${pt.partner_name || 'شريك'}` : `مسحوبات الشريك: ${pt.partner_name || 'شريك'}`,
        pt.created_at || new Date().toISOString()
      ]);
    }

    // 7. Sync Employee Advances
    const unsyncedAdvances = await db.allAsync(`
      SELECT ea.*, e.name as employee_name
      FROM employee_advances ea
      LEFT JOIN employees e ON ea.employee_id = e.id
      WHERE ea.amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'employee_advance' AND cdt.reference_id = CAST(ea.id AS TEXT)
        )
    `);

    for (const adv of unsyncedAdvances) {
      const txNum = 'JRN-ADV-' + adv.id;
      await db.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, 'outflow', 'employee_advance', ?, ?, ?, ?, 'employee_advance', ?, ?, ?)
      `, [
        txNum,
        adv.amount,
        normalizeMethod(adv.payment_method),
        null,
        adv.employee_name || 'موظف',
        String(adv.id),
        `صرف سلفة للموظف: ${adv.employee_name || 'موظف'}${adv.reason ? ` (${adv.reason})` : ''}`,
        adv.advance_date ? `${adv.advance_date} 12:00:00` : (adv.created_at || new Date().toISOString())
      ]);
    }

    // 8. Sync Salary Settlements
    const unsyncedSettlements = await db.allAsync(`
      SELECT es.*, e.name as employee_name
      FROM employee_salary_settlements es
      LEFT JOIN employees e ON es.employee_id = e.id
      WHERE (es.paid_amount > 0 OR es.net_salary > 0)
        AND NOT EXISTS (
          SELECT 1 FROM cash_drawer_transactions cdt 
          WHERE cdt.reference_type = 'salary_settlement' AND cdt.reference_id = CAST(es.id AS TEXT)
        )
    `);

    for (const set of unsyncedSettlements) {
      const txNum = 'JRN-SAL-' + set.id;
      const payAmt = set.paid_amount != null ? set.paid_amount : (set.net_salary || 0);
      await db.runAsync(`
        INSERT INTO cash_drawer_transactions
        (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
        VALUES (?, 'outflow', 'salary_settlement', ?, ?, ?, ?, 'salary_settlement', ?, ?, ?)
      `, [
        txNum,
        payAmt,
        normalizeMethod(set.payment_method),
        set.admin_id || null,
        set.employee_name || 'موظف',
        String(set.id),
        `تقفيل وصرف مرتب شهر (${set.month}) للموظف: ${set.employee_name || 'موظف'}`,
        set.payment_date ? `${set.payment_date} 12:00:00` : (set.created_at || new Date().toISOString())
      ]);
    }
  } catch (err) {
    console.error('Error syncing historical transactions to drawer:', err);
  }
}

/**
 * Calculates unified balances and metrics for the Cash Drawer and Main Safe
 */
async function getCashDrawerAndSafeBalances() {
  await syncHistoricalTransactionsToDrawer();

  // 1. Get Main Safe record
  let safe = await db.getAsync('SELECT * FROM main_safe WHERE id = 1');
  if (!safe) {
    await db.runAsync('INSERT OR IGNORE INTO main_safe (id, balance, cash_balance) VALUES (1, 0, 0)');
    safe = { balance: 0, cash_balance: 0, bank_balance: 0, vodafone_cash_balance: 0, instapay_balance: 0 };
  }

  // 2. Compute Drawer Inflows by method
  const inflowsByMethod = await db.allAsync(`
    SELECT payment_method, SUM(amount) as total
    FROM cash_drawer_transactions
    WHERE transaction_type = 'inflow'
    GROUP BY payment_method
  `);

  // 3. Compute Drawer Outflows by method
  const outflowsByMethod = await db.allAsync(`
    SELECT payment_method, SUM(amount) as total
    FROM cash_drawer_transactions
    WHERE transaction_type = 'outflow'
    GROUP BY payment_method
  `);

  const drawerByMethod = {
    cash: 0,
    instapay: 0,
    vodafone_cash: 0,
    bank: 0
  };

  inflowsByMethod.forEach(r => {
    const m = normalizeMethod(r.payment_method);
    if (m in drawerByMethod) {
      drawerByMethod[m] = (drawerByMethod[m] || 0) + (r.total || 0);
    }
  });

  outflowsByMethod.forEach(r => {
    const m = normalizeMethod(r.payment_method);
    if (m in drawerByMethod) {
      drawerByMethod[m] = (drawerByMethod[m] || 0) - (r.total || 0);
    }
  });

  const totalDrawerBalance = drawerByMethod.cash + drawerByMethod.instapay + drawerByMethod.vodafone_cash + drawerByMethod.bank;

  // 4. Today's figures
  const todayInflows = await db.getAsync(`
    SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
    FROM cash_drawer_transactions
    WHERE transaction_type = 'inflow' AND date(created_at, 'localtime') = date('now', 'localtime')
  `);

  const todayOutflows = await db.getAsync(`
    SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
    FROM cash_drawer_transactions
    WHERE transaction_type = 'outflow' AND date(created_at, 'localtime') = date('now', 'localtime')
  `);

  const todayBreakdownCategory = await db.allAsync(`
    SELECT category, transaction_type, SUM(amount) as total, COUNT(*) as count
    FROM cash_drawer_transactions
    WHERE date(created_at, 'localtime') = date('now', 'localtime')
    GROUP BY category, transaction_type
  `);

  const todayBreakdownMethod = await db.allAsync(`
    SELECT payment_method, transaction_type, SUM(amount) as total
    FROM cash_drawer_transactions
    WHERE date(created_at, 'localtime') = date('now', 'localtime')
    GROUP BY payment_method, transaction_type
  `);

  // 5. Transfer totals
  const transfersInStats = await db.getAsync(`
    SELECT COALESCE(SUM(COALESCE(approved_amount, amount)), 0) as total, COUNT(*) as count
    FROM safe_transfers
    WHERE transfer_direction = 'drawer_to_safe' AND status IN ('approved', 'modified')
  `);

  const transfersOutStats = await db.getAsync(`
    SELECT COALESCE(SUM(COALESCE(approved_amount, amount)), 0) as total, COUNT(*) as count
    FROM safe_transfers
    WHERE transfer_direction = 'safe_to_drawer' AND status IN ('approved', 'modified')
  `);

  const pendingTransfers = await db.allAsync(`
    SELECT * FROM safe_transfers
    WHERE status = 'pending'
    ORDER BY id DESC
  `);

  return {
    drawer: {
      current_balance: totalDrawerBalance,
      by_method: drawerByMethod,
      cash_balance: drawerByMethod.cash,
      instapay_balance: drawerByMethod.instapay,
      vodafone_cash_balance: drawerByMethod.vodafone_cash,
      bank_balance: drawerByMethod.bank,
      today_inflow: todayInflows?.total || 0,
      today_outflow: todayOutflows?.total || 0,
      today_net: (todayInflows?.total || 0) - (todayOutflows?.total || 0),
      today_transactions_count: (todayInflows?.count || 0) + (todayOutflows?.count || 0)
    },
    safe: {
      current_balance: safe.balance || 0,
      cash_balance: safe.cash_balance || safe.balance || 0,
      bank_balance: safe.bank_balance || 0,
      total_transfers_in: transfersInStats?.total || 0,
      total_transfers_out: transfersOutStats?.total || 0,
      total_transfers_count: (transfersInStats?.count || 0) + (transfersOutStats?.count || 0),
      last_updated: safe.last_updated
    },
    pending_transfers: pendingTransfers,
    pending_transfers_count: pendingTransfers.length,
    today_breakdown_by_category: todayBreakdownCategory,
    today_breakdown_by_method: todayBreakdownMethod
  };
}

/**
 * Executes an approved safe transfer between Cash Drawer and Main Safe inside a transaction.
 */
async function executeApprovedSafeTransfer({ transferId, approvedAmount, adminId, adminName, adminNotes }) {
  return db.runInTransaction(async (tx) => {
    const transfer = await tx.getAsync('SELECT * FROM safe_transfers WHERE id = ?', [transferId]);
    if (!transfer || transfer.status !== 'pending') {
      return false;
    }

    const finalAmount = approvedAmount != null ? parseFloat(approvedAmount) : parseFloat(transfer.amount);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) {
      const err = new Error('مبلغ التحويل غير صالح');
      err.status = 400;
      throw err;
    }

    const nextStatus = (approvedAmount != null && Math.abs(finalAmount - Number(transfer.amount)) > 0.001) ? 'modified' : 'approved';
    const claim = await tx.runAsync(`
      UPDATE safe_transfers 
      SET status = ?, approved_by_id = ?, approved_by_name = ?, approved_amount = ?, notes = COALESCE(notes, '') || ?, resolved_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'pending'
    `, [
      nextStatus,
      adminId,
      adminName,
      finalAmount,
      adminNotes ? ` | ملاحظات الاعتماد: ${adminNotes}` : '',
      transferId
    ]);
    if (!claim || claim.changes !== 1) {
      return false;
    }

    const isDrawerToSafe = transfer.transfer_direction === 'drawer_to_safe';

    // 1. Atomically update Main Safe balance
    let safe = await tx.getAsync('SELECT * FROM main_safe WHERE id = 1');
    if (!safe) {
      await tx.runAsync('INSERT OR IGNORE INTO main_safe (id, balance, cash_balance) VALUES (1, 0, 0)');
      safe = { balance: 0 };
    }

    if (isDrawerToSafe) {
      await tx.runAsync(
        'UPDATE main_safe SET balance = COALESCE(balance, 0) + ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1',
        [finalAmount]
      );
    } else {
      const safeUpd = await tx.runAsync(
        'UPDATE main_safe SET balance = COALESCE(balance, 0) - ?, last_updated = CURRENT_TIMESTAMP WHERE id = 1 AND COALESCE(balance, 0) >= ?',
        [finalAmount, finalAmount]
      );
      if (!safeUpd || safeUpd.changes !== 1) {
        const err = new Error('رصيد الخزنة الرئيسية غير كافٍ لإتمام التحويل');
        err.status = 400;
        throw err;
      }
    }

    const updatedSafe = await tx.getAsync('SELECT balance FROM main_safe WHERE id = 1');
    const newSafeBalance = Number(updatedSafe?.balance || 0);

    // 2. Insert into Daily Journal (cash_drawer_transactions)
    const txNumber = `JRN-TRF-${transferId}-${Date.now()}`;
    const txType = isDrawerToSafe ? 'outflow' : 'inflow';
    const category = isDrawerToSafe ? 'drawer_to_safe' : 'safe_to_drawer';
    const notes = isDrawerToSafe 
      ? `تحويل نقدية من الدرج إلى الخزنة الرئيسية (المبلغ: ${finalAmount} ج.م)`
      : `تحويل وصرف عهدة نقدية من الخزنة الرئيسية إلى الدرج (المبلغ: ${finalAmount} ج.م)`;

    await tx.runAsync(`
      INSERT INTO cash_drawer_transactions 
      (transaction_number, transaction_type, category, amount, payment_method, safe_balance_after, user_id, user_name, reference_type, reference_id, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'transfer', ?, ?)
    `, [
      txNumber,
      txType,
      category,
      finalAmount,
      transfer.payment_method || 'cash',
      newSafeBalance,
      adminId || null,
      adminName || 'المدير العام',
      String(transferId),
      notes + (adminNotes ? ` | ملاحظات المدير: ${adminNotes}` : '')
    ]);

    // 3. Update action request if linked
    if (transfer.action_request_id) {
      await tx.runAsync(`
        UPDATE manager_action_requests
        SET status = ?, admin_id = ?, admin_name = ?, admin_notes = ?, resolved_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `, [
        nextStatus,
        adminId,
        adminName,
        adminNotes || '',
        transfer.action_request_id
      ]);
    }

    return true;
  });
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function parseSplitLegs(inv) {
  if (inv.payment_method !== 'split') return [];
  try {
    const parsed = typeof inv.payment_breakdown === 'string'
      ? JSON.parse(inv.payment_breakdown)
      : inv.payment_breakdown;
    if (Array.isArray(parsed)) return parsed.filter((l) => l && Number(l.amount) > 0);
  } catch (_) {}
  return [];
}

function buildInvoiceDrawerLegs(inv, splitLegs, residual) {
  if (residual <= 0.009) return [];

  if (splitLegs.length > 0) {
    const legsTotal = splitLegs.reduce((s, l) => s + (Number(l.amount) || 0), 0);
    if (legsTotal > 0 && Math.abs(legsTotal - residual) < 0.01) {
      return splitLegs.map((l) => ({ method: normalizeMethod(l.method), amount: roundMoney(l.amount) }));
    }
    if (legsTotal > 0) {
      let allocated = 0;
      const scaled = [];
      splitLegs.forEach((l, idx) => {
        const isLast = idx === splitLegs.length - 1;
        const amount = isLast
          ? roundMoney(residual - allocated)
          : roundMoney((Number(l.amount) || 0) * (residual / legsTotal));
        allocated = roundMoney(allocated + amount);
        if (amount > 0) scaled.push({ method: normalizeMethod(l.method), amount });
      });
      if (scaled.length > 0) return scaled;
    }
  }

  return [{ method: normalizeMethod(inv.payment_method), amount: roundMoney(residual) }];
}

async function insertInvoiceDrawerRows(inv, legs, createdAt) {
  const methodLabels = {
    cash: 'نقدي',
    vodafone_cash: 'محفظة',
    instapay: 'إنستاباي',
    bank: 'بنكي'
  };
  const stamp = createdAt || inv.created_at || new Date().toISOString();

  for (let idx = 0; idx < legs.length; idx++) {
    const leg = legs[idx];
    const txNum = legs.length > 1
      ? `JRN-INV-${inv.invoice_number || inv.id}-${leg.method}-${idx + 1}`
      : `JRN-INV-${inv.invoice_number || inv.id}`;
    const splitSuffix = legs.length > 1 ? ` (${methodLabels[leg.method] || leg.method} ضمن دفع متعدد)` : '';
    await db.runAsync(`
      INSERT INTO cash_drawer_transactions
      (transaction_number, transaction_type, category, amount, payment_method, user_id, user_name, reference_type, reference_id, notes, created_at)
      VALUES (?, 'inflow', 'sale', ?, ?, ?, ?, 'invoice', ?, ?, ?)
    `, [
      txNum,
      leg.amount,
      leg.method,
      inv.rep_id || null,
      inv.cashier_name || 'كاشير المبيعات',
      String(inv.id),
      `مبيعات فاتورة رقم #${inv.invoice_number || inv.id}${inv.customer_name ? ` - العميل: ${inv.customer_name}` : ''}${splitSuffix}`,
      stamp
    ]);
  }
}

/**
 * Keeps a single invoice's drawer inflow equal to
 * (paid_amount - money later collected through customer_payments).
 *
 * Those later collections are synced as their own `customer_payment` rows, so leaving them
 * inside the invoice row as well would count the same cash twice. Safe to call repeatedly:
 * it does nothing when the drawer already matches.
 *
 * Returns true when a row was inserted, updated or removed.
 */
async function reconcileInvoiceDrawerFlow(invoiceId) {
  const inv = await db.getAsync(`
    SELECT i.*, u.name as cashier_name, c.name as customer_name,
           COALESCE((SELECT SUM(cp.amount) FROM customer_payments cp WHERE cp.invoice_id = i.id), 0) AS linked_paid
    FROM invoices i
    LEFT JOIN users u ON i.rep_id = u.id
    LEFT JOIN customers c ON i.customer_id = c.id
    WHERE i.id = ?
  `, [invoiceId]);
  if (!inv) return false;

  const residual = roundMoney(Math.max(0, Number(inv.paid_amount || 0) - Number(inv.linked_paid || 0)));
  const desired = buildInvoiceDrawerLegs(inv, parseSplitLegs(inv), residual);

  const existing = await db.allAsync(
    "SELECT * FROM cash_drawer_transactions WHERE reference_type = 'invoice' AND reference_id = CAST(? AS TEXT) ORDER BY id ASC",
    [invoiceId]
  );

  const existingTotal = roundMoney(existing.reduce((s, r) => s + (Number(r.amount) || 0), 0));
  const desiredTotal = roundMoney(desired.reduce((s, d) => s + d.amount, 0));

  if (existing.length === 0 && desired.length === 0) return false;
  if (
    existing.length === 1 && desired.length === 1 &&
    Math.abs(existingTotal - desiredTotal) < 0.01 &&
    normalizeMethod(existing[0].payment_method) === desired[0].method
  ) {
    return false;
  }

  if (existing.length === 0) {
    await insertInvoiceDrawerRows(inv, desired, inv.created_at);
    return true;
  }

  const originalStamp = existing[0].created_at || inv.created_at;
  await db.runAsync(
    "DELETE FROM cash_drawer_transactions WHERE reference_type = 'invoice' AND reference_id = CAST(? AS TEXT)",
    [invoiceId]
  );
  if (desired.length > 0) {
    await insertInvoiceDrawerRows(inv, desired, originalStamp);
  }
  return true;
}

module.exports = {
  normalizeMethod,
  syncHistoricalTransactionsToDrawer,
  getCashDrawerAndSafeBalances,
  executeApprovedSafeTransfer,
  reconcileInvoiceDrawerFlow
};

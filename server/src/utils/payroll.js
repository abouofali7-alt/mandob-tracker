/**
 * Server-side payroll calculation.
 *
 * The settlement screen used to send its own totals, so the stored salary depended on whatever
 * the browser computed. This module derives the month from the actual records instead:
 * commissions (including approved overtime), advances, deductions, and unpaid leave.
 */

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function monthBounds(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const mm = match[2];
  return {
    start: `${match[1]}-${mm}-01`,
    end: `${match[1]}-${mm}-${String(lastDay).padStart(2, '0')}`,
    daysInMonth: lastDay
  };
}

/**
 * @returns {Promise<null | object>} null when the month or the employee is invalid
 */
async function computePayroll(db, employeeId, month) {
  const bounds = monthBounds(month);
  if (!bounds) return null;

  const employee = await db.getAsync('SELECT * FROM employees WHERE id = ?', [employeeId]);
  if (!employee) return null;

  const basic = round2(employee.basic_salary || 0);
  const dailyRate = basic > 0 ? round2(basic / 30) : 0;

  const commissionRows = await db.allAsync(
    `SELECT transaction_type, COALESCE(SUM(commission_amount), 0) AS amount, COUNT(*) AS count
     FROM employee_commissions
     WHERE employee_id = ? AND date(created_at) BETWEEN date(?) AND date(?)
     GROUP BY transaction_type`,
    [employeeId, bounds.start, bounds.end]
  );
  const commissionsBreakdown = (commissionRows || []).map((row) => ({
    type: row.transaction_type,
    amount: round2(row.amount),
    count: Number(row.count || 0)
  }));
  const commissionsTotal = round2(commissionsBreakdown.reduce((sum, item) => sum + item.amount, 0));
  const overtimeAmount = round2(
    commissionsBreakdown.filter((item) => item.type === 'overtime').reduce((sum, item) => sum + item.amount, 0)
  );

  const advancesRow = await db.getAsync(
    `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
     FROM employee_advances
     WHERE employee_id = ? AND COALESCE(status, 'deducted') != 'rejected'
       AND date(advance_date) BETWEEN date(?) AND date(?)`,
    [employeeId, bounds.start, bounds.end]
  );

  const deductionRows = await db.allAsync(
    `SELECT deduction_type, COALESCE(SUM(amount), 0) AS amount,
            COALESCE(SUM(days_deducted), 0) AS days, COUNT(*) AS count
     FROM employee_deductions
     WHERE employee_id = ? AND date(deduction_date) BETWEEN date(?) AND date(?)
     GROUP BY deduction_type`,
    [employeeId, bounds.start, bounds.end]
  );
  const deductionsBreakdown = (deductionRows || []).map((row) => ({
    type: row.deduction_type,
    amount: round2(row.amount),
    days: round2(row.days),
    count: Number(row.count || 0)
  }));
  const deductionsTotal = round2(deductionsBreakdown.reduce((sum, item) => sum + item.amount, 0));

  const attendanceRow = await db.getAsync(
    `SELECT COUNT(*) AS days_recorded,
            COALESCE(SUM(late_minutes), 0) AS late_minutes,
            COALESCE(SUM(overtime_minutes), 0) AS overtime_minutes
     FROM employee_attendance
     WHERE employee_id = ? AND attendance_date BETWEEN ? AND ?`,
    [employeeId, bounds.start, bounds.end]
  );

  const leavesRow = await db.getAsync(
    `SELECT COALESCE(SUM(days_count), 0) AS days
     FROM employee_leaves
     WHERE employee_id = ? AND status = 'approved' AND COALESCE(leave_type, 'annual') = 'unpaid'
       AND date(start_date) <= date(?) AND date(end_date) >= date(?)`,
    [employeeId, bounds.end, bounds.start]
  );

  const existingSettlement = await db.getAsync(
    'SELECT id, net_salary, created_at FROM employee_salary_settlements WHERE employee_id = ? AND month = ?',
    [employeeId, month]
  );

  const advancesTotal = round2(advancesRow?.total);
  const net = round2(basic + commissionsTotal - advancesTotal - deductionsTotal);

  return {
    employee: {
      id: employee.id,
      code: employee.code,
      name: employee.name,
      salary_type: employee.salary_type,
      allowed_leave_days: Number(employee.allowed_leave_days || 21)
    },
    month,
    period: bounds,
    basic_salary: basic,
    daily_rate: dailyRate,
    commissions_total: commissionsTotal,
    commissions_breakdown: commissionsBreakdown,
    overtime_amount: overtimeAmount,
    advances_total: advancesTotal,
    advances_count: Number(advancesRow?.count || 0),
    deductions_total: deductionsTotal,
    deductions_breakdown: deductionsBreakdown,
    attendance: {
      days_recorded: Number(attendanceRow?.days_recorded || 0),
      late_minutes: Number(attendanceRow?.late_minutes || 0),
      overtime_minutes: Number(attendanceRow?.overtime_minutes || 0)
    },
    unpaid_leave_days: round2(leavesRow?.days),
    net_salary: net,
    already_settled: Boolean(existingSettlement),
    existing_settlement: existingSettlement || null,
    calculated_at: new Date().toISOString()
  };
}

module.exports = { computePayroll, monthBounds, round2 };

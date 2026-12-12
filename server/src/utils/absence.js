/**
 * Automatic absence detection.
 *
 * Policy (per the owner): every calendar day is a working day, and an employee who does not
 * attend and has no approved leave for that day is absent. The absence is deducted
 * automatically at the daily rate; a repeated absence in the same month also raises a notice to
 * the manager so a disciplinary penalty can be considered on top.
 */
const { addDays, getCairoTimeData } = require('./shiftTime');

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function dateOf(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

function isBetween(date, start, end) {
  return date >= start && date <= end;
}

/**
 * Creates the missing 'absence' deductions for a date range.
 *
 * Safe to run repeatedly: an absence already recorded for that employee/date is skipped.
 *
 * @returns {Promise<{created:number, amount:number, holidays:number, repeated:Array, dates:string[]}>}
 */
async function scanAbsences(db, { fromDate, toDate } = {}) {
  const today = getCairoTimeData().dateStr;
  const end = toDate ? dateOf(toDate) : addDays(today, -1); // today is still in progress
  const start = fromDate ? dateOf(fromDate) : addDays(end, -29);
  const empty = { created: 0, amount: 0, holidays: 0, repeated: [], dates: [] };
  if (!start || !end || start > end) return empty;

  const holidayRows = await db.allAsync(
    'SELECT holiday_date FROM company_holidays WHERE holiday_date BETWEEN ? AND ?',
    [start, end]
  );
  const holidays = new Set((holidayRows || []).map((row) => dateOf(row.holiday_date)));

  const decisionRows = await db.allAsync(
    'SELECT work_date, status FROM workday_decisions WHERE work_date BETWEEN ? AND ?',
    [start, end]
  );
  const decisions = new Map((decisionRows || []).map((row) => [dateOf(row.work_date), row.status]));

  // holiday -> not counted; undecided (an unconfirmed Friday) -> not counted either, because
  // nobody should be charged for a decision the manager never took.
  const dayStatus = (date) => {
    const decided = decisions.get(date);
    if (decided) return decided;
    if (holidays.has(date)) return 'holiday';
    return new Date(`${date}T00:00:00Z`).getUTCDay() === 5 ? 'undecided' : 'normal';
  };
  const countedDates = new Set();
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    if (dayStatus(cursor) === 'normal' || dayStatus(cursor) === 'working') countedDates.add(cursor);
  }

  const employees = await db.allAsync(
    "SELECT id, name, basic_salary, created_at FROM employees WHERE status = 'active'"
  );
  if (!employees || employees.length === 0) return { ...empty, holidays: holidays.size };

  const attendanceRows = await db.allAsync(
    `SELECT employee_id, attendance_date FROM employee_attendance
     WHERE attendance_date BETWEEN ? AND ? AND employee_id IS NOT NULL`,
    [start, end]
  );
  const attended = new Map();
  for (const row of attendanceRows || []) {
    const key = Number(row.employee_id);
    if (!attended.has(key)) attended.set(key, new Set());
    attended.get(key).add(dateOf(row.attendance_date));
  }

  const leaveRows = await db.allAsync(
    `SELECT employee_id, start_date, end_date FROM employee_leaves
     WHERE status = 'approved' AND date(start_date) <= date(?) AND date(end_date) >= date(?)`,
    [end, start]
  );

  const existingRows = await db.allAsync(
    `SELECT employee_id, deduction_date FROM employee_deductions
     WHERE deduction_type = 'absence' AND deduction_date BETWEEN ? AND ?`,
    [start, end]
  );
  const alreadyRecorded = new Set(
    (existingRows || []).map((row) => `${Number(row.employee_id)}|${dateOf(row.deduction_date)}`)
  );

  // Walk the calendar once and build the list of dates inside the range.
  const dates = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) dates.push(cursor);

  let created = 0;
  let amountTotal = 0;
  const touchedEmployees = new Set();

  for (const employee of employees) {
    const employeeId = Number(employee.id);
    const dailyRate = round2(Number(employee.basic_salary || 0) / 30);
    const hiredOn = dateOf(employee.created_at) || start;
    const presents = attended.get(employeeId) || new Set();

    for (const date of dates) {
      if (!countedDates.has(date)) continue;
      if (date < hiredOn) continue;
      if (presents.has(date)) continue;
      if (alreadyRecorded.has(`${employeeId}|${date}`)) continue;

      const onLeave = (leaveRows || []).some(
        (leave) =>
          Number(leave.employee_id) === employeeId &&
          isBetween(date, dateOf(leave.start_date), dateOf(leave.end_date))
      );
      if (onLeave) continue;

      if (!(dailyRate > 0)) continue;

      await db.runAsync(
        `INSERT INTO employee_deductions
           (employee_id, deduction_date, deduction_type, days_deducted, amount, reason, notes)
         VALUES (?, ?, 'absence', 1, ?, ?, ?)`,
        [
          employeeId,
          date,
          dailyRate,
          `غياب بدون إذن مسبق (${date})`,
          `خصم آلي — لم يُسجّل حضور ولم توجد إجازة معتمدة لهذا اليوم`
        ]
      );

      alreadyRecorded.add(`${employeeId}|${date}`);
      created += 1;
      amountTotal += dailyRate;
      touchedEmployees.add(employeeId);
    }
  }

  // Repeated absence within the current month deserves the manager's attention.
  const monthStart = `${today.slice(0, 7)}-01`;
  const repeated = [];
  for (const employeeId of touchedEmployees) {
    const row = await db.getAsync(
      `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
       FROM employee_deductions
       WHERE employee_id = ? AND deduction_type = 'absence'
         AND deduction_date >= ? AND deduction_date <= ?`,
      [employeeId, monthStart, today]
    );
    if (Number(row?.count || 0) >= 2) {
      const employee = employees.find((item) => Number(item.id) === employeeId);
      repeated.push({
        employee_id: employeeId,
        employee_name: employee?.name || '',
        absences_this_month: Number(row.count),
        deducted_this_month: round2(row.total)
      });
    }
  }

  return {
    created,
    amount: round2(amountTotal),
    holidays: holidays.size,
    repeated,
    dates: [start, end]
  };
}

module.exports = { scanAbsences };

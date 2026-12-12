const test = require('node:test');
const assert = require('node:assert/strict');

const { prepareTestDb } = require('./helpers/test-db');
const { db, initDB } = prepareTestDb('absence');
const { scanAbsences } = require('../src/utils/absence');
const { getCairoTimeData, addDays } = require('../src/utils/shiftTime');

let employeeId;

test.before(async () => {
  await initDB();
  const res = await db.runAsync(
    `INSERT INTO employees (code, name, national_id, job_title, salary_type, basic_salary, allowed_leave_days, status, created_at)
     VALUES ('EMP-ABS-1', 'موظف غياب', '29001011333001', 'فني', 'salary', 3000, 21, 'active', '2026-01-01 08:00:00')`
  );
  employeeId = res.lastID;
});

async function absenceRows(from, to) {
  return db.allAsync(
    `SELECT deduction_date, amount FROM employee_deductions
     WHERE employee_id = ? AND deduction_type = 'absence' AND deduction_date BETWEEN ? AND ?`,
    [employeeId, from, to]
  );
}

test('creates one deduction per missing day at the daily rate', async () => {
  const result = await scanAbsences(db, { fromDate: '2026-11-03', toDate: '2026-11-05' });

  assert.equal(result.created, 3);
  assert.equal(result.amount, 300); // 3000/30 per day

  const rows = await absenceRows('2026-11-03', '2026-11-05');
  assert.equal(rows.length, 3);
  assert.equal(Number(rows[0].amount), 100);
});

test('running it again creates nothing', async () => {
  const result = await scanAbsences(db, { fromDate: '2026-11-03', toDate: '2026-11-05' });
  assert.equal(result.created, 0);
  assert.equal((await absenceRows('2026-11-03', '2026-11-05')).length, 3);
});

test('a day with attendance is not an absence', async () => {
  await db.runAsync(
    `INSERT INTO employee_attendance (employee_id, user_id, attendance_date, clock_in, status)
     VALUES (?, 1, '2026-11-10', '2026-11-10 09:05:00', 'present')`,
    [employeeId]
  );

  const result = await scanAbsences(db, { fromDate: '2026-11-10', toDate: '2026-11-11' });
  assert.equal(result.created, 1, 'only 11 Nov is missing');
  assert.equal((await absenceRows('2026-11-10', '2026-11-10')).length, 0);
});

test('an approved leave day is not an absence', async () => {
  await db.runAsync(
    `INSERT INTO employee_leaves (employee_id, start_date, end_date, days_count, leave_type, status)
     VALUES (?, '2026-11-17', '2026-11-18', 2, 'annual', 'approved')`,
    [employeeId]
  );

  const result = await scanAbsences(db, { fromDate: '2026-11-17', toDate: '2026-11-18' });
  assert.equal(result.created, 0);
});

test('an official holiday is not an absence', async () => {
  await db.runAsync(
    "INSERT INTO company_holidays (holiday_date, name) VALUES ('2026-11-24', 'عيد')"
  );

  const result = await scanAbsences(db, { fromDate: '2026-11-24', toDate: '2026-11-24' });
  assert.equal(result.created, 0);
  assert.equal(result.holidays, 1);
});

test('a second absence in the same month is reported to the manager', async () => {
  const today = getCairoTimeData().dateStr;
  const monthStart = `${today.slice(0, 7)}-01`;
  const first = monthStart;
  const second = addDays(monthStart, 1);
  const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

  // Two working days inside the current month are needed; skip early in the month and Fridays
  // (an undecided Friday is deliberately excluded from absence).
  if (second >= today || weekday(first) === 5 || weekday(second) === 5) return;

  const result = await scanAbsences(db, { fromDate: first, toDate: second });
  const flagged = result.repeated.find((item) => item.employee_id === employeeId);
  assert.ok(flagged, 'two or more absences in the month must be flagged');
  assert.ok(flagged.absences_this_month >= 2);
});

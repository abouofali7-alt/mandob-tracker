const test = require('node:test');
const assert = require('node:assert/strict');

const { prepareTestDb } = require('./helpers/test-db');
const { db, initDB } = prepareTestDb('workday');

const { resolveDayStatus, pendingCandidates, setDayDecision, tomorrowCandidates } = require('../src/utils/workday');
const { scanAbsences } = require('../src/utils/absence');

// 2026-12-11 is a Friday; 2026-12-14 is a Monday.
const FRIDAY = '2026-12-11';
const MONDAY = '2026-12-14';
const OFFICIAL = '2026-12-17';

test.before(async () => {
  await initDB();
  await db.runAsync("INSERT INTO company_holidays (holiday_date, name) VALUES (?, 'عيد تجريبي')", [OFFICIAL]);
});

test('a normal day needs no decision', async () => {
  const status = await resolveDayStatus(db, MONDAY);
  assert.equal(status.status, 'normal');
  assert.equal(status.decided, true);
});

test('a Friday waits for the manager', async () => {
  const status = await resolveDayStatus(db, FRIDAY);
  assert.equal(status.status, 'undecided');
  assert.equal(status.decided, false);
  assert.equal(status.reason, 'friday');
});

test('an official holiday defaults to a holiday', async () => {
  const status = await resolveDayStatus(db, OFFICIAL);
  assert.equal(status.status, 'holiday');
  assert.equal(status.decided, false);
});

test('the manager can turn an official holiday into a working day', async () => {
  const saved = await setDayDecision(db, OFFICIAL, 'working', 1, 'نعمل لتعويض التأخير');
  assert.equal(saved.ok, true);

  const status = await resolveDayStatus(db, OFFICIAL);
  assert.equal(status.status, 'working');
  assert.equal(status.decided, true);
});

test('the manager can announce a Friday as a holiday', async () => {
  await setDayDecision(db, FRIDAY, 'holiday', 1, '');
  const status = await resolveDayStatus(db, FRIDAY);
  assert.equal(status.status, 'holiday');
  assert.equal(status.decided, true);
});

test('an invalid decision is refused', async () => {
  assert.equal((await setDayDecision(db, MONDAY, 'maybe', 1, '')).ok, false);
  assert.equal((await setDayDecision(db, 'not-a-date', 'holiday', 1, '')).ok, false);
});

test('only undecided candidates are pending', async () => {
  const pending = await pendingCandidates(db, '2026-12-14', '2026-12-20');
  const dates = pending.map((item) => item.date);
  assert.ok(dates.includes('2026-12-18'), 'the next Friday is still undecided');
  assert.ok(!dates.includes(FRIDAY), 'an already decided day is not pending');
  assert.ok(!dates.includes(OFFICIAL), 'a day decided as working is not pending');
});

test('tomorrow is offered as a candidate', async () => {
  // 2026-12-17 is a Thursday, 2026-12-18 is a Friday.
  const pending = await tomorrowCandidates(db, '2026-12-17');
  assert.deepEqual(pending.map((item) => item.date), ['2026-12-18']);
});

test('absence skips holidays and undecided Fridays but counts a decided working day', async () => {
  await db.runAsync(
    `INSERT INTO employees (code, name, national_id, job_title, salary_type, basic_salary, allowed_leave_days, status, created_at)
     VALUES ('EMP-WD-1', 'موظف قرار', '29001011444001', 'فني', 'salary', 3000, 21, 'active', '2026-01-01 08:00:00')`
  );

  // 2026-12-14 (Mon, working), 15 (Tue, working), 16 (Wed, working), 17 (Thu, decided working),
  // 18 (Fri, undecided).
  await setDayDecision(db, OFFICIAL, 'working', 1, '');

  const result = await scanAbsences(db, { fromDate: '2026-12-14', toDate: '2026-12-18' });

  const rows = await db.allAsync(
    "SELECT deduction_date FROM employee_deductions WHERE deduction_type = 'absence' AND deduction_date BETWEEN '2026-12-14' AND '2026-12-18' ORDER BY deduction_date"
  );
  const dates = rows.map((row) => String(row.deduction_date).slice(0, 10));

  assert.ok(dates.includes('2026-12-14'), 'Monday is charged');
  assert.ok(dates.includes('2026-12-17'), 'a holiday declared as working is charged');
  assert.ok(!dates.includes('2026-12-18'), 'the undecided Friday is not charged');
  assert.equal(result.created, dates.length);
});

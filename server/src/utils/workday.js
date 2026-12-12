/**
 * Optional holidays for official holidays and Fridays.
 *
 * A day is a candidate when it is an official holiday or a Friday. The manager decides on the
 * evening before whether tomorrow is a holiday or a normal working day:
 *
 *  - 'holiday'    : attendance and employee logins are refused, and no absence is counted.
 *  - 'working'    : a completely normal day, absence and penalties apply.
 *  - 'undecided'  : only produced for Fridays nobody decided on. Employees may still work, but
 *                   the day is left out of the absence calculation so nobody is charged for a
 *                   decision that was never taken.
 *  - 'normal'     : an ordinary day.
 */
const { addDays, getCairoTimeData } = require('./shiftTime');

const FRIDAY = 5;

function weekdayOf(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

function isFriday(dateStr) {
  return weekdayOf(dateStr) === FRIDAY;
}

/**
 * @returns {Promise<{date:string,status:'holiday'|'working'|'undecided'|'normal',decided:boolean,reason:string,name?:string,note?:string}>}
 */
async function resolveDayStatus(db, dateStr) {
  const date = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { date, status: 'normal', decided: true, reason: 'invalid' };
  }

  const decision = await db.getAsync('SELECT * FROM workday_decisions WHERE work_date = ?', [date]);
  if (decision) {
    return {
      date,
      status: decision.status,
      decided: true,
      reason: 'decision',
      decided_by: decision.decided_by,
      decided_at: decision.decided_at,
      note: decision.note || ''
    };
  }

  const holiday = await db.getAsync('SELECT name FROM company_holidays WHERE holiday_date = ?', [date]);
  if (holiday) {
    return { date, status: 'holiday', decided: false, reason: 'official', name: holiday.name || 'عيد رسمي' };
  }

  if (isFriday(date)) {
    return { date, status: 'undecided', decided: false, reason: 'friday' };
  }

  return { date, status: 'normal', decided: true, reason: 'normal' };
}

/**
 * Candidate days (official holidays and Fridays) that still need a decision.
 */
async function pendingCandidates(db, fromDate, toDate) {
  const start = String(fromDate || '').slice(0, 10);
  const end = String(toDate || '').slice(0, 10);
  const pending = [];

  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) {
    const status = await resolveDayStatus(db, cursor);
    if (status.status === 'undecided' || (status.status === 'holiday' && !status.decided)) {
      pending.push(status);
    }
  }

  return pending;
}

/**
 * Decide a day. Monthly/annual holidays already stored in company_holidays are never deleted:
 * a decision only records the manager's choice for that specific date.
 */
async function setDayDecision(db, dateStr, status, decidedBy, note) {
  const date = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, message: 'صيغة التاريخ غير صالحة (YYYY-MM-DD)' };
  }
  if (!['holiday', 'working'].includes(status)) {
    return { ok: false, message: 'القرار يجب أن يكون holiday أو working' };
  }

  await db.runAsync(
    `INSERT INTO workday_decisions (work_date, status, decided_by, decided_at, note)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?)
     ON CONFLICT(work_date) DO UPDATE SET
       status = excluded.status,
       decided_by = excluded.decided_by,
       decided_at = CURRENT_TIMESTAMP,
       note = excluded.note`,
    [date, status, decidedBy || null, note || '']
  );

  return { ok: true, date, status };
}

/**
 * Tomorrow's pending candidates, used by the evening reminder.
 */
async function tomorrowCandidates(db, nowIso) {
  const today = nowIso ? String(nowIso).slice(0, 10) : getCairoTimeData().dateStr;
  const tomorrow = addDays(today, 1);
  return pendingCandidates(db, tomorrow, tomorrow);
}

module.exports = {
  isFriday,
  resolveDayStatus,
  pendingCandidates,
  setDayDecision,
  tomorrowCandidates,
  FRIDAY
};

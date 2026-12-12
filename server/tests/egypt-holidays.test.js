const test = require('node:test');
const assert = require('node:assert/strict');

const { buildYearHolidays } = require('../src/utils/egyptHolidays');

test('2026 is complete and contains the official list', () => {
  const result = buildYearHolidays(2026);

  assert.equal(result.complete, true);
  assert.equal(result.holidays.length, 20);

  const dates = result.holidays.map((item) => item.date);
  assert.ok(dates.includes('2026-01-07'), 'Coptic Christmas');
  assert.ok(dates.includes('2026-03-19'), 'Eid al-Fitr starts');
  assert.ok(dates.includes('2026-05-07'), 'Labour Day moved to 7 May');
  assert.ok(!dates.includes('2026-05-01'), '1 May 2026 is not a holiday (moved)');
  assert.ok(dates.includes('2026-10-06'), 'Armed Forces Day');
});

test('an unannounced year only proposes the fixed dates', () => {
  const result = buildYearHolidays(2031);

  assert.equal(result.complete, false);
  assert.equal(result.holidays.length, 6);
  const dates = result.holidays.map((item) => item.date);
  assert.ok(dates.includes('2031-01-07'));
  assert.ok(dates.includes('2031-10-06'));
  assert.ok(!dates.some((date) => date.startsWith('2031-03-19')), 'no guessed lunar dates');
});

test('an invalid year returns nothing', () => {
  assert.deepEqual(buildYearHolidays(1800).holidays, []);
  assert.deepEqual(buildYearHolidays('abc').holidays, []);
});

/**
 * Egyptian official holidays.
 *
 * Two kinds:
 *  - fixed Gregorian dates (Coptic Christmas, Police Day, Sinai, Labour Day, June 30, October 6)
 *  - movable religious dates (Eid al-Fitr, Arafat, Eid al-Adha, Islamic New Year, Mawlid,
 *    Sham El-Nessim) that follow the lunar/Coptic calendars and change every year.
 *
 * Only the years announced by the presidency are listed in full. For any other year we return
 * just the fixed dates and flag the list as incomplete, because guessing a lunar date could make
 * the system deduct an absence on a real holiday — or the opposite.
 */

const CONFIRMED_YEARS = {
  2026: [
    { date: '2026-01-07', name: 'عيد الميلاد المجيد' },
    { date: '2026-01-29', name: 'عيد ثورة 25 يناير وعيد الشرطة' },
    { date: '2026-03-19', name: 'عيد الفطر المبارك' },
    { date: '2026-03-20', name: 'عيد الفطر المبارك' },
    { date: '2026-03-21', name: 'عيد الفطر المبارك' },
    { date: '2026-03-22', name: 'عيد الفطر المبارك' },
    { date: '2026-03-23', name: 'عيد الفطر المبارك' },
    { date: '2026-04-13', name: 'شم النسيم' },
    { date: '2026-04-25', name: 'عيد تحرير سيناء' },
    { date: '2026-05-07', name: 'عيد العمال (مؤجل من 1 مايو)' },
    { date: '2026-05-26', name: 'وقفة عيد الأضحى المبارك' },
    { date: '2026-05-27', name: 'عيد الأضحى المبارك' },
    { date: '2026-05-28', name: 'عيد الأضحى المبارك' },
    { date: '2026-05-29', name: 'عيد الأضحى المبارك' },
    { date: '2026-05-30', name: 'عيد الأضحى المبارك' },
    { date: '2026-05-31', name: 'عيد الأضحى المبارك' },
    { date: '2026-06-18', name: 'رأس السنة الهجرية' },
    { date: '2026-06-30', name: 'ثورة 30 يونيو' },
    { date: '2026-08-27', name: 'المولد النبوي الشريف' },
    { date: '2026-10-06', name: 'عيد القوات المسلحة' }
  ]
};

const FIXED_HOLIDAYS = [
  { month: 1, day: 7, name: 'عيد الميلاد المجيد' },
  { month: 1, day: 25, name: 'عيد ثورة 25 يناير وعيد الشرطة' },
  { month: 4, day: 25, name: 'عيد تحرير سيناء' },
  { month: 5, day: 1, name: 'عيد العمال' },
  { month: 6, day: 30, name: 'ثورة 30 يونيو' },
  { month: 10, day: 6, name: 'عيد القوات المسلحة' }
];

function pad(value) {
  return String(value).padStart(2, '0');
}

/**
 * @param {number} year
 * @returns {{ year:number, complete:boolean, holidays:Array<{date:string,name:string}> }}
 */
function buildYearHolidays(year) {
  const numericYear = Number(year);
  if (!Number.isInteger(numericYear) || numericYear < 2000 || numericYear > 2100) {
    return { year: numericYear, complete: false, holidays: [] };
  }

  const confirmed = CONFIRMED_YEARS[numericYear];
  if (confirmed) {
    return { year: numericYear, complete: true, holidays: confirmed.map((item) => ({ ...item })) };
  }

  return {
    year: numericYear,
    complete: false,
    holidays: FIXED_HOLIDAYS.map((item) => ({
      date: `${numericYear}-${pad(item.month)}-${pad(item.day)}`,
      name: item.name
    }))
  };
}


/**
 * Insert the official holidays of a year. Existing dates are left untouched so a manual edit
 * (or deletion) is never overwritten by the import.
 *
 * @param {{ getAsync: Function, runAsync: Function }} executor
 * @param {number} year
 */
async function importHolidaysForYear(executor, year) {
  const { holidays } = buildYearHolidays(year);
  let inserted = 0;

  for (const holiday of holidays) {
    const existing = await executor.getAsync('SELECT id FROM company_holidays WHERE holiday_date = ?', [holiday.date]);
    if (existing) continue;
    await executor.runAsync('INSERT INTO company_holidays (holiday_date, name) VALUES (?, ?)', [holiday.date, holiday.name]);
    inserted += 1;
  }

  return { inserted, total: holidays.length };
}

module.exports = { buildYearHolidays, importHolidaysForYear, CONFIRMED_YEARS, FIXED_HOLIDAYS };

const DAY_MINUTES = 24 * 60;

/**
 * Parse "HH:MM" or "HH:MM:SS" into total integer minutes since 00:00.
 */
function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const parts = timeStr.trim().split(':');
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return h * 60 + m;
}

/**
 * Add deltaDays (positive or negative) to a YYYY-MM-DD string using pure UTC calendar math.
 */
function addDays(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Return current (or given) Date formatted in Africa/Cairo timezone.
 */
function getCairoTimeData(now = new Date()) {
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);

  const timeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(now);

  return { dateStr, timeStr, fullIso: `${dateStr} ${timeStr}` };
}

/**
 * Exact elapsed minutes from (dateA, timeA) to (dateB, timeB).
 */
function diffMinutesBetween(dateA, timeA, dateB, timeB) {
  const [y1, m1, d1] = dateA.split('-').map(Number);
  const [h1, min1, s1] = (timeA || '00:00:00').split(':').map(v => parseInt(v, 10) || 0);
  const [y2, m2, d2] = dateB.split('-').map(Number);
  const [h2, min2, s2] = (timeB || '00:00:00').split(':').map(v => parseInt(v, 10) || 0);

  const msA = Date.UTC(y1, m1 - 1, d1, h1, min1, s1);
  const msB = Date.UTC(y2, m2 - 1, d2, h2, min2, s2);
  return Math.floor((msB - msA) / 60000);
}

/**
 * Return true when the shift starts on one calendar day and ends on the next day (e.g. 21:00 -> 05:00).
 */
function isOvernightShift(startTime = '09:00', endTime = '17:00') {
  return timeToMinutes(endTime) < timeToMinutes(startTime);
}

/**
 * Total duration of a shift in minutes, handling overnight shifts cleanly.
 */
function getShiftDurationMinutes(startTime = '09:00', endTime = '17:00') {
  const startMins = timeToMinutes(startTime);
  const endMins = timeToMinutes(endTime);
  if (endMins < startMins) {
    return (DAY_MINUTES - startMins) + endMins;
  }
  return Math.max(0, endMins - startMins);
}

/**
 * Compute unified shift window context for any shift (daytime, evening, or cross-midnight overnight).
 */
function getShiftContext({ startTime = '09:00', endTime = '17:00', nowDateStr, nowTimeStr }) {
  const startMins = timeToMinutes(startTime);
  const endMins = timeToMinutes(endTime);
  const currentMins = timeToMinutes(nowTimeStr);
  const overnight = endMins < startMins;
  const durationMins = overnight ? (DAY_MINUTES - startMins + endMins) : Math.max(60, endMins - startMins);
  const shiftHours = Math.max(1, durationMins / 60);

  if (!overnight) {
    return {
      isOvernight: false,
      shiftDate: nowDateStr,
      shiftEndDate: nowDateStr,
      shiftDurationMinutes: durationMins,
      shiftHours,
      isBeforeShift: currentMins < startMins,
      isAfterShift: currentMins >= endMins,
      minutesUntilStart: Math.max(0, startMins - currentMins),
      minutesSinceStart: currentMins - startMins,
      minutesAfterEnd: currentMins - endMins
    };
  }

  // Overnight shift (e.g. 21:00 -> 05:00): split off-duty gap [endMins .. startMins] at midpoint
  const offDutyMidMins = endMins + Math.floor((startMins - endMins) / 2);

  if (currentMins >= startMins) {
    // Active shift started today (e.g. 21:00 .. 23:59)
    return {
      isOvernight: true,
      shiftDate: nowDateStr,
      shiftEndDate: addDays(nowDateStr, 1),
      shiftDurationMinutes: durationMins,
      shiftHours,
      isBeforeShift: false,
      isAfterShift: false,
      minutesUntilStart: 0,
      minutesSinceStart: currentMins - startMins,
      minutesAfterEnd: currentMins - (DAY_MINUTES + endMins)
    };
  }

  if (currentMins < endMins) {
    // Active shift started yesterday, now after midnight (e.g. 00:00 .. 04:59)
    return {
      isOvernight: true,
      shiftDate: addDays(nowDateStr, -1),
      shiftEndDate: nowDateStr,
      shiftDurationMinutes: durationMins,
      shiftHours,
      isBeforeShift: false,
      isAfterShift: false,
      minutesUntilStart: 0,
      minutesSinceStart: (DAY_MINUTES - startMins) + currentMins,
      minutesAfterEnd: currentMins - endMins
    };
  }

  if (currentMins < offDutyMidMins) {
    // Post-shift window belonging to yesterday's shift (e.g. 05:00 .. 12:59)
    return {
      isOvernight: true,
      shiftDate: addDays(nowDateStr, -1),
      shiftEndDate: nowDateStr,
      shiftDurationMinutes: durationMins,
      shiftHours,
      isBeforeShift: false,
      isAfterShift: true,
      minutesUntilStart: startMins - currentMins,
      minutesSinceStart: (DAY_MINUTES - startMins) + currentMins,
      minutesAfterEnd: currentMins - endMins
    };
  }

  // Pre-shift window for tonight's upcoming shift (e.g. 13:00 .. 20:59)
  return {
    isOvernight: true,
    shiftDate: nowDateStr,
    shiftEndDate: addDays(nowDateStr, 1),
    shiftDurationMinutes: durationMins,
    shiftHours,
    isBeforeShift: true,
    isAfterShift: false,
    minutesUntilStart: startMins - currentMins,
    minutesSinceStart: currentMins - startMins,
    minutesAfterEnd: currentMins - (DAY_MINUTES + endMins)
  };
}

/**
 * Format minute count in Arabic ("X ساعة و Y دقيقة").
 */
function formatRemainingTimeAr(diffMins) {
  const safe = Math.max(0, Math.round(diffMins));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours > 0 && mins > 0) return `${hours} ساعة و ${mins} دقيقة`;
  if (hours > 0) return `${hours} ساعة`;
  return `${mins} دقيقة`;
}

/**
 * Fetch attendance settings from system_settings with defaults.
 */
async function getAttendanceSettings(db) {
  const rows = await db.allAsync(`
    SELECT key, value FROM system_settings
    WHERE key IN (
      'work_start_time', 'work_end_time', 'late_grace_minutes',
      'late_hourly_rate_multiplier', 'overtime_hourly_multiplier',
      'clock_out_lockout_enabled'
    )
  `);
  const settings = {
    work_start_time: '09:00',
    work_end_time: '17:00',
    late_grace_minutes: '15',
    late_hourly_rate_multiplier: '1.0',
    overtime_hourly_multiplier: '1.5',
    clock_out_lockout_enabled: '1'
  };
  rows.forEach(r => {
    if (r.value !== undefined && r.value !== null && r.value !== '') {
      settings[r.key] = r.value;
    }
  });
  return settings;
}

/**
 * Resolve effective shift start/end times for a user, falling back to company defaults.
 */
function resolveEffectiveShift(user, companySettings) {
  return {
    startTime: user?.work_start_time || companySettings?.work_start_time || '09:00',
    endTime: user?.work_end_time || companySettings?.work_end_time || '17:00'
  };
}

module.exports = {
  timeToMinutes,
  addDays,
  getCairoTimeData,
  diffMinutesBetween,
  isOvernightShift,
  getShiftDurationMinutes,
  getShiftContext,
  formatRemainingTimeAr,
  getAttendanceSettings,
  resolveEffectiveShift
};

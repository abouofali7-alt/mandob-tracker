const DAY_MINUTES = 24 * 60;

export function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const parts = timeStr.trim().split(':');
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return h * 60 + m;
}

export function isOvernightShift(startTime = '09:00', endTime = '17:00') {
  return timeToMinutes(endTime) < timeToMinutes(startTime);
}

export function getShiftDurationMinutes(startTime = '09:00', endTime = '17:00') {
  const startMins = timeToMinutes(startTime);
  const endMins = timeToMinutes(endTime);
  if (endMins < startMins) {
    return (DAY_MINUTES - startMins) + endMins;
  }
  return Math.max(0, endMins - startMins);
}

export function formatShiftDurationAr(startTime = '09:00', endTime = '17:00') {
  const mins = getShiftDurationMinutes(startTime, endTime);
  if (mins <= 0) return '0 دقيقة';
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs > 0 && rem > 0) return `${hrs} ساعة و ${rem} دقيقة`;
  if (hrs > 0) return `${hrs} ساعة`;
  return `${rem} دقيقة`;
}

/**
 * Format HH:MM (24h) as 12-hour Arabic label like "09:00 م" or "05:00 ص".
 */
export function formatTime12hAr(timeStr) {
  if (!timeStr || typeof timeStr !== 'string') return '—';
  const parts = timeStr.trim().split(':');
  const h24 = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (Number.isNaN(h24) || Number.isNaN(m)) return timeStr;
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatRemainingTimeAr(diffMins) {
  const safe = Math.max(0, Math.round(diffMins));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs > 0 && mins > 0) return `${hrs} ساعة و ${mins} دقيقة`;
  if (hrs > 0) return `${hrs} ساعة`;
  return `${mins} دقيقة`;
}

/**
 * Mirror backend shift window calculation in browser local/Cairo time.
 */
export function getShiftContext(startTime = '09:00', endTime = '17:00', now = new Date()) {
  const startMins = timeToMinutes(startTime);
  const endMins = timeToMinutes(endTime);
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const overnight = endMins < startMins;

  if (!overnight) {
    return {
      isOvernight: false,
      isBeforeShift: currentMins < startMins,
      isAfterShift: currentMins >= endMins,
      minutesUntilStart: Math.max(0, startMins - currentMins),
      minutesSinceStart: currentMins - startMins
    };
  }

  const offDutyMidMins = endMins + Math.floor((startMins - endMins) / 2);

  if (currentMins >= startMins) {
    return {
      isOvernight: true,
      isBeforeShift: false,
      isAfterShift: false,
      minutesUntilStart: 0,
      minutesSinceStart: currentMins - startMins
    };
  }

  if (currentMins < endMins) {
    return {
      isOvernight: true,
      isBeforeShift: false,
      isAfterShift: false,
      minutesUntilStart: 0,
      minutesSinceStart: (DAY_MINUTES - startMins) + currentMins
    };
  }

  if (currentMins < offDutyMidMins) {
    return {
      isOvernight: true,
      isBeforeShift: false,
      isAfterShift: true,
      minutesUntilStart: startMins - currentMins,
      minutesSinceStart: (DAY_MINUTES - startMins) + currentMins
    };
  }

  return {
    isOvernight: true,
    isBeforeShift: true,
    isAfterShift: false,
    minutesUntilStart: startMins - currentMins,
    minutesSinceStart: currentMins - startMins
  };
}

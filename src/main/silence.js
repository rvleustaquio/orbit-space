function minutesOf(hhmm) {
  const [h, m] = String(hhmm || '')
    .split(':')
    .map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isDndActive(settings, now = Date.now()) {
  const until = Number(settings?.dndUntil) || 0;
  return until === -1 || until > now;
}

/** Overnight ranges (22:00–06:00) wrap past midnight; equal start/end means always on. */
function isWithinWorkHours(service, date = new Date()) {
  if (!service?.workHoursEnabled) return true;
  const start = minutesOf(service.workStart);
  const end = minutesOf(service.workEnd);
  if (start === end) return true;
  const cur = date.getHours() * 60 + date.getMinutes();
  return start < end ? cur >= start && cur < end : cur >= start || cur < end;
}

/** Silenced = no notifications and no sound while in background. */
function isSilenced(service, settings) {
  return isDndActive(settings) || !isWithinWorkHours(service);
}

/** Next 08:00 strictly after now. */
function tomorrowMorning(now = new Date()) {
  const d = new Date(now);
  d.setHours(8, 0, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d.getTime();
}

module.exports = { isDndActive, isWithinWorkHours, isSilenced, tomorrowMorning };

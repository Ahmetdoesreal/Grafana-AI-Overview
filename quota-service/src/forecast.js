const HOUR = 3600 * 1000;
/** Round to one decimal place, keeping null. */
function round(value) {
  if (value === null) {
    return null;
  }
  return Math.round(value * 10) / 10;
}

function recentRatePerHour(previous, used, windowMs, nowMs) {
  // Readings are oldest first. Look back one fifth of the window (1 h for a 5 h quota).
  const cutoff = nowMs - windowMs / 5;
  const base = previous.find((reading) => {
    const fetchedAt = Date.parse(reading.fetchedAt);
    return fetchedAt >= cutoff && fetchedAt < nowMs;
  });
  if (!base) {
    return null;
  }

  // A single 1% step over a short interval overstates usage, especially for weekly quotas.
  const intervalMs = nowMs - Date.parse(base.fetchedAt);
  if (intervalMs < windowMs / 20) {
    return null;
  }
  return Math.max(0, (used - base.usedPercent) / (intervalMs / HOUR));
}

function exhaustionBeforeReset(remaining, rate, nowMs, resetMs) {
  if (remaining === 0) {
    return new Date(nowMs).toISOString();
  }
  if (!rate || rate <= 0) {
    return null;
  }
  const exhaustionMs = nowMs + (remaining / rate) * HOUR;
  return exhaustionMs < resetMs ? new Date(exhaustionMs).toISOString() : null;
}

/** Estimate when a quota will run out, preferring the recent pace over the window average. */
export function forecastWindow(window, previous = [], now = new Date()) {
  if (window.availability !== 'ok' || !window.resetsAt || !window.windowMinutes) {
    return null;
  }
  const nowMs = now.getTime();
  const resetMs = Date.parse(window.resetsAt);
  if (!Number.isFinite(resetMs) || resetMs <= nowMs) {
    return null;
  }
  const windowMs = window.windowMinutes * 60000;
  const msToReset = resetMs - nowMs;
  const elapsedHours = (windowMs - msToReset) / HOUR;
  const used = window.usedPercent;
  let averageRate = null;
  if (elapsedHours > 0) {
    averageRate = used / elapsedHours;
  }
  const recentRate = recentRatePerHour(previous, used, windowMs, nowMs);

  let basis = 'none';
  if (recentRate !== null) {
    basis = 'recent';
  } else if (averageRate !== null) {
    basis = 'average';
  }

  const remaining = Math.max(0, 100 - used);
  // The recent pace is closer to how the user works right now; the window average is the fallback.
  const rate = recentRate ?? averageRate;
  const exhaustsAt = exhaustionBeforeReset(remaining, rate, nowMs, resetMs);
  return {
    elapsedHours: round(elapsedHours),
    hoursToReset: round(msToReset / HOUR),
    averageRatePerHour: round(averageRate),
    recentRatePerHour: round(recentRate),
    basis,
    exhaustsAt,
    willExhaustBeforeReset: exhaustsAt !== null,
  };
}

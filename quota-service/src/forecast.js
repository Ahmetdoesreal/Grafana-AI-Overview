const HOUR = 3600 * 1000;

/**
 * Burn-rate forecast for one quota window.
 *
 * averageRate: the window started (windowMinutes − time to reset) ago, so used% / elapsed hours
 *   is the average pace since it opened. Works from a single reading.
 * recentRate: change since the oldest stored reading of the same window instance in the last
 *   fifth of the window (1 h for 5 h, ~1.4 days for a week); reflects the current pace when usage
 *   was bursty. Providers report whole percents, so a gap shorter than a twentieth of the window
 *   (15 min / ~8 h) is ignored: one 1% step over 30 minutes would otherwise read as 2%/h on a weekly window.
 * The projection uses the recent rate when there is one, else the average.
 */
export function forecastWindow(window, previous = [], now = new Date()) {
  if (window.availability !== 'ok' || !window.resetsAt || !window.windowMinutes) {
    return null;
  }
  const nowMs = now.getTime();
  const resetMs = Date.parse(window.resetsAt);
  if (!Number.isFinite(resetMs) || resetMs <= nowMs) {
    return null;
  }
  const msToReset = resetMs - nowMs;
  const elapsedMs = window.windowMinutes * 60000 - msToReset;
  const used = window.usedPercent;
  const remaining = Math.max(0, 100 - used);

  const averageRate = elapsedMs > 0 ? used / (elapsedMs / HOUR) : null;

  let recentRate = null;
  const windowMs = window.windowMinutes * 60000;
  const cutoff = nowMs - windowMs / 5;
  const base = previous.find((p) => Date.parse(p.fetchedAt) >= cutoff && Date.parse(p.fetchedAt) < nowMs);
  if (base) {
    const dtMs = nowMs - Date.parse(base.fetchedAt);
    const dtHours = dtMs / HOUR;
    if (dtMs >= windowMs / 20) {
      recentRate = Math.max(0, (used - base.usedPercent) / dtHours);
    }
  }

  const rate = recentRate ?? averageRate;
  let exhaustsAt = null;
  if (remaining === 0) {
    exhaustsAt = now.toISOString();
  } else if (rate && rate > 0) {
    exhaustsAt = new Date(nowMs + (remaining / rate) * HOUR).toISOString();
  }
  const willExhaustBeforeReset = exhaustsAt !== null && Date.parse(exhaustsAt) < resetMs;

  const round = (x) => (x === null ? null : Math.round(x * 10) / 10);
  return {
    elapsedHours: round(elapsedMs / HOUR),
    hoursToReset: round(msToReset / HOUR),
    averageRatePerHour: round(averageRate),
    recentRatePerHour: round(recentRate),
    basis: recentRate !== null ? 'recent' : averageRate !== null ? 'average' : 'none',
    exhaustsAt: willExhaustBeforeReset ? exhaustsAt : null,
    willExhaustBeforeReset,
  };
}

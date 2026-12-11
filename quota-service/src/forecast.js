const HOUR = 3600 * 1000;

/**
 * Burn-rate forecast for one quota window.
 *
 * averageRate: the window started (windowMinutes − time to reset) ago, so used% / elapsed hours
 *   is the average pace since it opened. Works from a single reading.
 * recentRate: change since the oldest stored reading of the same window instance within
 *   `recentHours`; reflects the current pace when usage was bursty.
 * The projection uses the recent rate when there is one, else the average.
 */
export function forecastWindow(window, previous = [], now = new Date(), recentHours = 1) {
  if (window.availability !== 'ok' || !window.resetsAt || !window.windowMinutes) {
    return null;
  }
  const nowMs = now.getTime();
  const resetMs = Date.parse(window.resetsAt);
  const msToReset = Math.max(0, resetMs - nowMs);
  const elapsedMs = window.windowMinutes * 60000 - msToReset;
  const used = window.usedPercent;
  const remaining = Math.max(0, 100 - used);

  const averageRate = elapsedMs > 0 ? used / (elapsedMs / HOUR) : null;

  let recentRate = null;
  const cutoff = nowMs - recentHours * HOUR;
  const base = previous.find((p) => Date.parse(p.fetchedAt) >= cutoff && Date.parse(p.fetchedAt) < nowMs);
  if (base) {
    const dtHours = (nowMs - Date.parse(base.fetchedAt)) / HOUR;
    // Ignore gaps too short to be meaningful (< 2 minutes).
    if (dtHours >= 1 / 30) {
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

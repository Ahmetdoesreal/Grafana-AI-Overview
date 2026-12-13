function localTimeParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = {};
  for (const { type, value } of formatter.formatToParts(date)) {
    if (type !== 'literal') {
      parts[type] = Number(value);
    }
  }
  return parts;
}

function offsetMs(timestamp, timeZone) {
  const { year, month, day, hour, minute, second } = localTimeParts(timestamp, timeZone);
  return Date.UTC(year, month - 1, day, hour, minute, second) - timestamp;
}

/** The UTC instant of a wall-clock time in `timeZone`. Month is 1-based. */
export function zonedToUtc(year, month, day, hour, minute, timeZone) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetMs(guess, timeZone);
  // Re-check once in case the guess crossed a DST change.
  return new Date(guess - offsetMs(first, timeZone));
}

/** Wall-clock date parts of `date` in `timeZone`. Month is 1-based. */
export function zonedParts(date, timeZone) {
  const { year, month, day } = localTimeParts(date, timeZone);
  return { year, month, day };
}

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runCommand } from '../run.js';
import { zonedParts, zonedToUtc } from '../timezone.js';

const HELPER = join(dirname(fileURLToPath(import.meta.url)), 'claude_usage_pty.py');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Parse a reset label such as "9:20am" or "Dec 12, 9am" in `timeZone` into an ISO instant.
 * A label without a date is the next time that clock time occurs.
 */
export function parseResetLabel(label, timeZone, now = new Date()) {
  const m = label.trim().match(/^(?:([A-Za-z]{3})\w*\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (!m) {
    return null;
  }
  const [, mon, day, h, min, ampm] = m;
  let hour = (+h % 12) + (ampm.toLowerCase() === 'pm' ? 12 : 0);
  const minute = min ? +min : 0;
  const today = zonedParts(now, timeZone);

  if (mon) {
    const month = MONTHS.indexOf(mon.toLowerCase()) + 1;
    if (month === 0) {
      return null;
    }
    let at = zonedToUtc(today.year, month, +day, hour, minute, timeZone);
    // "Jan 2" seen in late December belongs to next year.
    if (at.getTime() < now.getTime() - 24 * 3600 * 1000) {
      at = zonedToUtc(today.year + 1, month, +day, hour, minute, timeZone);
    }
    return at.toISOString();
  }

  let at = zonedToUtc(today.year, today.month, today.day, hour, minute, timeZone);
  if (at.getTime() <= now.getTime()) {
    at = new Date(at.getTime() + 24 * 3600 * 1000);
  }
  return at.toISOString();
}

/**
 * Pure: read the quota bars from the text of Claude Code's /usage screen.
 * "Current session" is the 5-hour window; "Current week (all models)" the weekly one;
 * any other "Current week (<model>)" becomes an extra weekly window for that model.
 */
export function parseClaudeUsageScreen(text, now = new Date()) {
  const flat = text.replace(/[▀-▟]/g, ' ').replace(/\s+/g, ' ');
  const re = /Current (session|week \(([^)]+)\))\s*(\d+(?:\.\d+)?)%\s*used\s*Resets\s+(.+?)\s*\(([A-Za-z_]+\/[A-Za-z_/]+)\)/g;
  const found = new Map();

  for (const m of flat.matchAll(re)) {
    const [, kind, model, pct, resetLabel, tz] = m;
    let id;
    let label;
    if (kind === 'session') {
      id = '5h';
      label = 'Current session';
    } else if (model.toLowerCase() === 'all models') {
      id = 'weekly';
      label = 'Current week (all models)';
    } else {
      id = `weekly:${model.toLowerCase()}`;
      label = `Current week (${model})`;
    }
    // The TUI redraws; the last occurrence is the freshest.
    found.set(id, {
      id,
      label,
      usedPercent: +pct,
      windowMinutes: id === '5h' ? 300 : 10080,
      resetsAt: parseResetLabel(resetLabel, tz, now),
      availability: 'ok',
    });
  }

  if (found.size === 0) {
    throw new Error('Could not find quota bars on the Claude /usage screen');
  }
  for (const id of ['5h', 'weekly']) {
    if (!found.has(id)) {
      found.set(id, { id, availability: 'unknown' });
    }
  }
  const order = (w) => (w.id === '5h' ? 0 : w.id === 'weekly' ? 1 : 2);
  return {
    plan: null,
    groups: [{ id: 'claude', name: 'Claude', windows: [...found.values()].sort((a, b) => order(a) - order(b)) }],
  };
}

async function readClaudePlan(run, cwd, timeoutMs) {
  try {
    const output = await run('claude', ['auth', 'status', '--json'], { cwd, timeoutMs });
    const status = JSON.parse(output);
    const plan = typeof status.subscriptionType === 'string' ? status.subscriptionType.trim() : '';
    return status.loggedIn === true && plan && !/^(unknown|other)$/i.test(plan) ? plan : null;
  } catch {
    // Older CLIs or logins without subscription metadata can still provide quota.
    return null;
  }
}

export async function readClaude({ timeoutMs = 60000, cwd = process.cwd(), run = runCommand } = {}) {
  const [text, plan] = await Promise.all([
    run('python3', ['-I', HELPER, cwd], { timeoutMs }),
    readClaudePlan(run, cwd, Math.min(timeoutMs, 5000)),
  ]);
  return { ...parseClaudeUsageScreen(text), plan };
}

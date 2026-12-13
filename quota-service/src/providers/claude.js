import { fileURLToPath } from 'node:url';
import { runCommand } from '../run.js';
import { zonedParts, zonedToUtc } from '../timezone.js';

const HELPER = fileURLToPath(new URL('./claude_usage_pty.py', import.meta.url));
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse a reset label such as "9:20am" or "Dec 12, 9am" in `timeZone` into an ISO instant.
 * A label without a date is the next time that clock time occurs.
 */
export function parseResetLabel(label, timeZone, now = new Date()) {
  const match = label.trim().match(/^(?:([A-Za-z]{3})\w*\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (!match) {
    return null;
  }
  const [, monthName, dayText, hourText, minuteText = '0', period] = match;
  const hour = (Number(hourText) % 12) + (period.toLowerCase() === 'pm' ? 12 : 0);
  const minute = Number(minuteText);
  const today = zonedParts(now, timeZone);

  if (!monthName) {
    const reset = zonedToUtc(today.year, today.month, today.day, hour, minute, timeZone);
    const nextReset = reset <= now ? new Date(reset.getTime() + DAY_MS) : reset;
    return nextReset.toISOString();
  }

  const month = MONTHS.indexOf(monthName.toLowerCase()) + 1;
  if (month === 0) {
    return null;
  }
  const day = Number(dayText);
  const reset = zonedToUtc(today.year, month, day, hour, minute, timeZone);
  // "Jan 2" seen in late December belongs to next year.
  if (reset.getTime() < now.getTime() - DAY_MS) {
    return zonedToUtc(today.year + 1, month, day, hour, minute, timeZone).toISOString();
  }
  return reset.toISOString();
}

function windowInfo(model) {
  if (!model) {
    return { id: '5h', label: 'Current session' };
  }
  if (model.toLowerCase() === 'all models') {
    return { id: 'weekly', label: 'Current week (all models)' };
  }
  return { id: `weekly:${model.toLowerCase()}`, label: `Current week (${model})` };
}

/** Read quota bars from the text of Claude Code's /usage screen. */
export function parseClaudeUsageScreen(text, now = new Date()) {
  const flat = text.replace(/[▀-▟]/g, ' ').replace(/\s+/g, ' ');
  const bar = /Current (?:session|week \(([^)]+)\))\s*(\d+(?:\.\d+)?)%\s*used\s*Resets\s+(.+?)\s*\(([A-Za-z_]+\/[A-Za-z_/]+)\)/g;
  const matches = [...flat.matchAll(bar)];
  if (matches.length === 0) {
    throw new Error('Could not find quota bars on the Claude /usage screen');
  }

  // Keep the standard windows first, even if the screen only shows a model-specific limit.
  const windows = new Map([
    ['5h', { id: '5h', availability: 'unknown' }],
    ['weekly', { id: 'weekly', availability: 'unknown' }],
  ]);
  for (const [, model, percent, resetLabel, timeZone] of matches) {
    const { id, label } = windowInfo(model);
    // Redraws can repeat a bar. The latest one wins.
    windows.set(id, {
      id,
      label,
      usedPercent: Number(percent),
      windowMinutes: id === '5h' ? 300 : 10080,
      resetsAt: parseResetLabel(resetLabel, timeZone, now),
      availability: 'ok',
    });
  }

  return {
    plan: null,
    groups: [{ id: 'claude', name: 'Claude', windows: [...windows.values()] }],
  };
}

async function readClaudePlan(run, cwd, timeoutMs) {
  try {
    const output = await run('claude', ['auth', 'status', '--json'], { cwd, timeoutMs });
    const status = JSON.parse(output);
    if (status.loggedIn !== true || typeof status.subscriptionType !== 'string') {
      return null;
    }
    const plan = status.subscriptionType.trim();
    if (!plan || /^(unknown|other)$/i.test(plan)) {
      return null;
    }
    return plan;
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

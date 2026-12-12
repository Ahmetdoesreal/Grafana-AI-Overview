import { runCommand } from '../run.js';

const WINDOW_MINUTES = { '5h': 300, weekly: 10080 };

/** Pure: turn `agy usage --json` output into a provider reading. Groups are taken as reported. */
export function parseAgyUsage(json) {
  const groups = json?.command?.data?.groups;
  if (json?.status !== 'SUCCESS' || !Array.isArray(groups)) {
    throw new Error(`agy usage did not succeed (status: ${json?.status ?? 'unknown'})`);
  }
  return {
    plan: null,
    groups: groups.map((g) => {
      const windows = (g.buckets ?? []).map((b) => {
        const remaining = b.remaining_fraction;
        if (!Number.isFinite(remaining) || remaining < 0 || remaining > 1) {
          return { id: b.window, availability: 'unknown' };
        }
        return {
          id: b.window,
          usedPercent: Math.round((1 - remaining) * 1000) / 10,
          windowMinutes: WINDOW_MINUTES[b.window] ?? null,
          resetsAt: b.reset_time ?? null,
          availability: 'ok',
        };
      });
      // A window the group does not report is unknown, not proven absent from the plan.
      for (const id of ['5h', 'weekly']) {
        if (!windows.some((w) => w.id === id)) {
          windows.push({ id, availability: 'unknown' });
        }
      }
      return {
        id: g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        name: g.name,
        description: typeof g.description === 'string' ? g.description : null,
        windows,
      };
    }),
  };
}

export async function readAntigravity({ timeoutMs = 30000 } = {}) {
  const stdout = await runCommand('agy', ['usage', '--json'], { timeoutMs });
  let json;
  try {
    json = JSON.parse(stdout);
  } catch {
    throw new Error('agy usage returned non-JSON output');
  }
  return parseAgyUsage(json);
}

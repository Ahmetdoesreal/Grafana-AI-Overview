import { runCommand } from '../run.js';

const WINDOW_MINUTES = { '5h': 300, weekly: 10080 };

function parseWindow(bucket) {
  const { window: id, remaining_fraction: remaining } = bucket;
  if (!Number.isFinite(remaining) || remaining < 0 || remaining > 1) {
    return { id, availability: 'unknown' };
  }

  return {
    id,
    usedPercent: Math.round((1 - remaining) * 1000) / 10,
    windowMinutes: WINDOW_MINUTES[id] ?? null,
    resetsAt: bucket.reset_time ?? null,
    availability: 'ok',
  };
}

/** "Gemini Models" → "gemini-models" */
function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function parseGroup({ name, description, buckets }) {
  const windows = (buckets ?? []).map(parseWindow);
  // A missing bucket alone tells us nothing about the account's plan.
  for (const id of Object.keys(WINDOW_MINUTES)) {
    if (!windows.some((window) => window.id === id)) {
      windows.push({ id, availability: 'unknown' });
    }
  }

  return {
    id: slugify(name),
    name,
    description: typeof description === 'string' ? description : null,
    windows,
  };
}

/** Pure: turn `agy usage --json` output into a provider reading. Groups are taken as reported. */
export function parseAgyUsage(json) {
  const groups = json?.command?.data?.groups;
  if (json?.status !== 'SUCCESS' || !Array.isArray(groups)) {
    throw new Error(`agy usage başarısız oldu (durum: ${json?.status ?? 'bilinmiyor'}).`);
  }
  return { plan: null, groups: groups.map(parseGroup) };
}

export async function readAntigravity({ timeoutMs = 30000 } = {}) {
  const stdout = await runCommand('agy', ['usage', '--json'], { timeoutMs });
  let json;
  try {
    json = JSON.parse(stdout);
  } catch {
    throw new Error('agy usage JSON olmayan bir çıktı döndürdü.');
  }
  return parseAgyUsage(json);
}

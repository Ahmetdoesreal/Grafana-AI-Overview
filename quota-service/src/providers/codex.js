import { runCommand } from '../run.js';

const WINDOW_IDS = { 300: '5h', 10080: 'weekly' };
const RATE_LIMITS_REQUEST_ID = 2;

function resetTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** Convert a Codex rate-limit window ({usedPercent, windowDurationMins, resetsAt}) to our shape. */
function toWindow({ usedPercent, windowDurationMins: windowMinutes, resetsAt }) {
  if (!Number.isInteger(windowMinutes) || windowMinutes <= 0) {
    return null;
  }
  const id = WINDOW_IDS[windowMinutes] ?? `${windowMinutes}m`;
  if (!Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100) {
    return { id, windowMinutes, availability: 'unknown' };
  }
  return { id, usedPercent, windowMinutes, resetsAt: resetTime(resetsAt), availability: 'ok' };
}

function parseWindows({ primary, secondary }) {
  const reported = [];
  for (const limit of [primary, secondary]) {
    if (limit) {
      reported.push(toWindow(limit));
    }
  }

  // toWindow returns null for a duration it cannot identify. If every reported window was identified,
  // a standard window that is missing is not in the plan. Otherwise we cannot tell.
  const allIdentified = reported.length > 0 && reported.every((window) => window !== null);
  const missingAvailability = allIdentified ? 'not_in_plan' : 'unknown';

  // Start with both standard windows, then fill in what Codex reported.
  const windows = new Map();
  for (const id of Object.values(WINDOW_IDS)) {
    windows.set(id, { id, availability: missingAvailability });
  }
  for (const window of reported) {
    if (window === null) {
      continue;
    }
    // If both limits have the same duration, keep the first one.
    if (windows.get(window.id)?.availability === 'ok') {
      continue;
    }
    windows.set(window.id, window);
  }
  return [...windows.values()];
}

/** Pure: turn an `account/rateLimits/read` result into a provider reading. */
export function parseCodexRateLimits(result) {
  const limits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  if (!limits) {
    throw new Error('Codex yanıtında rateLimits yok.');
  }

  return {
    plan: limits.planType ?? result.rateLimits?.planType ?? null,
    groups: [{ id: 'codex', name: 'Codex', windows: parseWindows(limits) }],
  };
}

function findRateLimitsResponse(stdout) {
  for (const line of stdout.split('\n')) {
    if (!line.startsWith('{')) {
      continue;
    }
    try {
      const message = JSON.parse(line);
      if (message.id === RATE_LIMITS_REQUEST_ID) {
        return message;
      }
    } catch {
      // The last line may be incomplete until the next chunk arrives.
    }
  }
}

/** Ask `codex app-server` over JSON-RPC (stdio) for the account's rate limits. */
export async function readCodex({ timeoutMs = 20000 } = {}) {
  const clientInfo = { name: 'grafana-quota-service', version: '0.1.0' };
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo } },
    { jsonrpc: '2.0', method: 'initialized' },
    { jsonrpc: '2.0', id: RATE_LIMITS_REQUEST_ID, method: 'account/rateLimits/read' },
  ];
  const input = messages.map((message) => JSON.stringify(message)).join('\n') + '\n';

  const response = await runCommand('codex', ['app-server'], {
    input,
    timeoutMs,
    until: findRateLimitsResponse,
  });

  if (response.error) {
    throw new Error(`Codex app-server hatası: ${response.error.message ?? JSON.stringify(response.error)}`);
  }
  return parseCodexRateLimits(response.result);
}

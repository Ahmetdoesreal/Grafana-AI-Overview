import { runCommand } from '../run.js';

const WINDOW_IDS = { 300: '5h', 10080: 'weekly' };

/** Convert a Codex rate-limit window ({usedPercent, windowDurationMins, resetsAt}) to our shape. */
function toWindow(raw) {
  if (!Number.isInteger(raw.windowDurationMins) || raw.windowDurationMins <= 0) {
    return null;
  }
  const id = WINDOW_IDS[raw.windowDurationMins] ?? `${raw.windowDurationMins}m`;
  if (!Number.isFinite(raw.usedPercent) || raw.usedPercent < 0 || raw.usedPercent > 100) {
    return { id, windowMinutes: raw.windowDurationMins, availability: 'unknown' };
  }
  const reset = Number.isFinite(raw.resetsAt) && raw.resetsAt > 0 ? new Date(raw.resetsAt * 1000) : null;
  return {
    id,
    usedPercent: raw.usedPercent,
    windowMinutes: raw.windowDurationMins,
    resetsAt: reset && Number.isFinite(reset.getTime()) ? reset.toISOString() : null,
    availability: 'ok',
  };
}

/** Pure: turn an `account/rateLimits/read` result into a provider reading. */
export function parseCodexRateLimits(result) {
  const limits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  if (!limits) {
    throw new Error('Codex response has no rateLimits');
  }

  const reported = [limits.primary, limits.secondary].filter(Boolean).map(toWindow);
  const byId = new Map();
  for (const window of reported) {
    if (window && (!byId.has(window.id) || byId.get(window.id).availability === 'unknown')) {
      byId.set(window.id, window);
    }
  }
  const standard = Object.values(WINDOW_IDS);
  const availability = reported.length > 0 && reported.every(Boolean) ? 'not_in_plan' : 'unknown';
  const windows = standard.map((id) => byId.get(id) ?? { id, availability });
  windows.push(...[...byId.values()].filter((window) => !standard.includes(window.id)));

  return {
    plan: limits.planType ?? result.rateLimits?.planType ?? null,
    groups: [
      {
        id: 'codex',
        name: 'Codex',
        windows,
      },
    ],
  };
}

/** Ask `codex app-server` over JSON-RPC (stdio) for the account's rate limits. */
export async function readCodex({ timeoutMs = 20000 } = {}) {
  const input =
    [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'grafana-quota-service', version: '0.1.0' } } },
      { jsonrpc: '2.0', method: 'initialized' },
      { jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read' },
    ]
      .map((m) => JSON.stringify(m))
      .join('\n') + '\n';

  const response = await runCommand('codex', ['app-server'], {
    input,
    timeoutMs,
    until: (stdout) => {
      for (const line of stdout.split('\n')) {
        if (!line.startsWith('{')) {
          continue;
        }
        try {
          const msg = JSON.parse(line);
          if (msg.id === 2) {
            return msg;
          }
        } catch {
          // partial line; wait for more output
        }
      }
      return undefined;
    },
  });

  if (response.error) {
    throw new Error(`Codex app-server error: ${response.error.message ?? JSON.stringify(response.error)}`);
  }
  return parseCodexRateLimits(response.result);
}

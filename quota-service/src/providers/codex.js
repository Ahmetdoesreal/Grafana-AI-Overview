import { runCommand } from '../run.js';

const WINDOW_IDS = { 300: '5h', 10080: 'weekly' };

/** Convert a Codex rate-limit window ({usedPercent, windowDurationMins, resetsAt}) to our shape. */
function toWindow(raw, fallbackId) {
  if (!raw) {
    return { id: fallbackId, availability: 'not_in_plan' };
  }
  const id = WINDOW_IDS[raw.windowDurationMins] ?? `${raw.windowDurationMins}m`;
  return {
    id,
    usedPercent: raw.usedPercent,
    windowMinutes: raw.windowDurationMins,
    resetsAt: raw.resetsAt ? new Date(raw.resetsAt * 1000).toISOString() : null,
    availability: 'ok',
  };
}

/** Pure: turn an `account/rateLimits/read` result into a provider reading. */
export function parseCodexRateLimits(result) {
  const limits = result?.rateLimits;
  if (!limits) {
    throw new Error('Codex response has no rateLimits');
  }
  return {
    plan: limits.planType ?? null,
    groups: [
      {
        id: 'codex',
        name: 'Codex',
        windows: [toWindow(limits.primary, '5h'), toWindow(limits.secondary, 'weekly')],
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

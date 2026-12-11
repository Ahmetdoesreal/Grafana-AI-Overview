import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { ProviderCache } from './cache.js';
import { ReadingStore } from './store.js';
import { forecastWindow } from './forecast.js';
import { readClaude } from './providers/claude.js';
import { readCodex } from './providers/codex.js';
import { readAntigravity } from './providers/antigravity.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const minutes = (envName, fallback) => (Number(process.env[envName]) || fallback) * 60000;

/** Add a burn-rate forecast to every window of a provider snapshot. */
export function withForecasts(snapshot, store) {
  if (!snapshot.lastSuccessAt) {
    return snapshot;
  }
  const at = new Date(snapshot.lastSuccessAt);
  return {
    ...snapshot,
    groups: snapshot.groups.map((g) => ({
      ...g,
      windows: g.windows.map((w) => {
        const previous = store && w.availability === 'ok' ? store.previous(snapshot.provider, g.id, w.id, w.resetsAt, snapshot.lastSuccessAt) : [];
        return { ...w, forecast: forecastWindow(w, previous, at) };
      }),
    })),
  };
}

export function createApp({ cache, store, allowedOrigins }) {
  const send = (req, res, status, body) => {
    const origin = req.headers.origin;
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (origin && allowedOrigins.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'OPTIONS') {
        const origin = req.headers.origin;
        res.writeHead(204, {
          ...(origin && allowedOrigins.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        return res.end();
      }
      if (req.method !== 'GET') {
        return send(req, res, 405, { error: 'Method not allowed' });
      }

      if (url.pathname === '/api/health') {
        return send(req, res, 200, { status: 'ok', providers: cache.names() });
      }

      if (url.pathname === '/api/usage') {
        const requested = url.searchParams.get('provider');
        const names = requested ? requested.split(',').map((s) => s.trim()).filter(Boolean) : cache.names();
        const unknown = names.filter((n) => !cache.names().includes(n));
        if (unknown.length) {
          return send(req, res, 400, { error: `Unknown provider: ${unknown.join(', ')}`, providers: cache.names() });
        }
        // Each provider refreshes on its own schedule; one slow or failing CLI does not block the others' data.
        const snapshots = await Promise.all(names.map((n) => cache.get(n)));
        return send(req, res, 200, {
          generatedAt: new Date().toISOString(),
          providers: snapshots.map((s) => withForecasts(s, store)),
        });
      }

      if (url.pathname === '/api/history') {
        const hours = Math.min(Number(url.searchParams.get('hours')) || 24, 24 * 14);
        const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
        const provider = url.searchParams.get('provider') || undefined;
        return send(req, res, 200, { since, readings: store.history({ provider, since }) });
      }

      return send(req, res, 404, { error: 'Not found' });
    } catch (err) {
      return send(req, res, 500, { error: err.message });
    }
  });
}

function main() {
  const port = Number(process.env.QUOTA_PORT) || 8787;
  const allowedOrigins = (process.env.QUOTA_ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000').split(',');
  const store = new ReadingStore(process.env.QUOTA_DB || join(ROOT, 'data', 'quota.sqlite'));
  const claudeCwd = process.env.CLAUDE_USAGE_CWD || resolve(ROOT, '..');

  const cache = new ProviderCache({
    store,
    providers: {
      claude: { read: () => readClaude({ cwd: claudeCwd }), ttlMs: minutes('CLAUDE_REFRESH_MIN', 15) },
      codex: { read: () => readCodex(), ttlMs: minutes('CODEX_REFRESH_MIN', 5) },
      antigravity: { read: () => readAntigravity(), ttlMs: minutes('ANTIGRAVITY_REFRESH_MIN', 10) },
    },
    onError: (name, err) => console.error(`[${new Date().toISOString()}] ${name}: ${err.message}`),
  });

  // Bind to loopback only: the service runs local CLIs with the user's accounts.
  createApp({ cache, store, allowedOrigins }).listen(port, '127.0.0.1', () => {
    console.log(`quota-service listening on http://127.0.0.1:${port}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

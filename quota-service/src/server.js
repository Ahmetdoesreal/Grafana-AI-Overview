import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { ProviderCache } from './cache.js';
import { ReadingStore } from './store.js';
import { forecastWindow } from './forecast.js';
import { readInWorker } from './provider-worker.js';
import { Advisor, askCodex, askOllama } from './ai.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const minutes = (envName, fallback) => (Number(process.env[envName]) || fallback) * 60000;
const clock = () => new Date().toLocaleTimeString('tr-TR');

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

function readJsonBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
      } else {
        chunks.push(c);
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Body is not valid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function createApp({ cache, store, allowedOrigins, advisor }) {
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
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        return res.end();
      }

      if (url.pathname === '/api/ai/advise') {
        if (req.method !== 'POST') {
          return send(req, res, 405, { error: 'Use POST' });
        }
        if (!advisor) {
          return send(req, res, 404, { error: 'AI advice is not configured' });
        }
        // Each answer spends real quota: only the Grafana page (or a local tool without an Origin)
        // may ask, and only with a JSON body, which browsers must preflight.
        const origin = req.headers.origin;
        if (origin && !allowedOrigins.includes(origin)) {
          return send(req, res, 403, { error: 'Origin not allowed' });
        }
        if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
          return send(req, res, 415, { error: 'Content-Type must be application/json' });
        }
        try {
          const body = await readJsonBody(req);
          const result = await advisor.advise(body.prompt, body.backend || undefined);
          return send(req, res, 200, result);
        } catch (err) {
          return send(req, res, err.status ?? 502, { error: err.message });
        }
      }

      if (req.method !== 'GET') {
        return send(req, res, 405, { error: 'Method not allowed' });
      }

      if (url.pathname === '/api/health') {
        return send(req, res, 200, {
          status: 'ok',
          providers: cache.names(),
          ai: advisor ? { backends: advisor.names(), default: advisor.defaultBackend } : null,
        });
      }

      if (url.pathname === '/api/usage') {
        const requested = url.searchParams.get('provider');
        const names = requested ? requested.split(',').map((s) => s.trim()).filter(Boolean) : cache.names();
        const unknown = names.filter((n) => !cache.names().includes(n));
        if (unknown.length) {
          return send(req, res, 400, { error: `Unknown provider: ${unknown.join(', ')}`, providers: cache.names() });
        }
        const refreshMinutes = url.searchParams.has('refreshMinutes') ? Number(url.searchParams.get('refreshMinutes')) : undefined;
        if (refreshMinutes !== undefined &&
            (names.length !== 1 || !Number.isInteger(refreshMinutes) || refreshMinutes < 1 || refreshMinutes > 60)) {
          return send(req, res, 400, { error: 'refreshMinutes must be a whole number from 1 to 60 for a single provider' });
        }
        const refreshMs = refreshMinutes === undefined ? undefined : refreshMinutes * 60000;
        // Keep batch requests available for local clients. Grafana queries each provider separately.
        const snapshots = await Promise.all(names.map((n) => cache.get(n, refreshMs)));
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
      claude: { read: () => readInWorker('claude', { cwd: claudeCwd }), ttlMs: minutes('CLAUDE_REFRESH_MIN', 15) },
      codex: { read: () => readInWorker('codex'), ttlMs: minutes('CODEX_REFRESH_MIN', 5) },
      antigravity: { read: () => readInWorker('antigravity'), ttlMs: minutes('ANTIGRAVITY_REFRESH_MIN', 10) },
    },
    // One line per CLI run, so it is visible that reads stop when no dashboard is open.
    onRead: (name, ms) => console.log(`[${clock()}] ${name}: kota okundu (${(ms / 1000).toFixed(1)} sn)`),
    onError: (name, err) => console.error(`[${clock()}] ${name}: okuma başarısız: ${err.message}`),
  });

  const ollama = {
    url: process.env.OLLAMA_URL || 'http://127.0.0.1:11434',
    model: process.env.OLLAMA_MODEL || 'qwen2.5:3b',
  };
  const advisor = new Advisor({
    defaultBackend: process.env.AI_BACKEND || 'codex',
    backends: {
      codex: (prompt) => askCodex(prompt),
      ollama: (prompt) => askOllama(prompt, ollama),
    },
  });

  // Bind to loopback only: the service runs local CLIs with the user's accounts.
  createApp({ cache, store, allowedOrigins, advisor }).listen(port, '127.0.0.1', () => {
    console.log(`quota-service listening on http://127.0.0.1:${port}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { ProviderCache } from './cache.js';
import { ReadingStore } from './store.js';
import { forecastWindow } from './forecast.js';
import { readInWorker } from './provider-worker.js';
import { Advisor, askCodex, askOllama } from './ai.js';
import { OLLAMA_DEFAULTS, ollamaConnection, testOllama } from './ollama.js';
import { httpError } from './errors.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MINUTE_MS = 60000;
const MAX_HISTORY_HOURS = 24 * 14;
const AI_PATHS = ['/api/ai/advise', '/api/ai/ollama/test'];

/** An interval set in minutes by an environment variable (e.g. CODEX_REFRESH_MIN=5), in milliseconds. */
function minutesFromEnv(envName, fallbackMinutes) {
  const minutes = Number(process.env[envName]) || fallbackMinutes;
  return minutes * MINUTE_MS;
}

/** Current time for log lines, e.g. "14:05:09". */
function clock() {
  return new Date().toLocaleTimeString('tr-TR');
}

/** Add a burn-rate forecast to every window of a provider snapshot. */
export function withForecasts(snapshot, store) {
  const { provider, lastSuccessAt } = snapshot;
  if (!lastSuccessAt) {
    return snapshot;
  }

  const measuredAt = new Date(lastSuccessAt);
  function withForecast(groupId, window) {
    let previous = [];
    if (store && window.availability === 'ok') {
      previous = store.previous(provider, groupId, window.id, window.resetsAt, lastSuccessAt);
    }
    return { ...window, forecast: forecastWindow(window, previous, measuredAt) };
  }

  const groups = snapshot.groups.map((group) => ({
    ...group,
    windows: group.windows.map((window) => withForecast(group.id, window)),
  }));
  return { ...snapshot, groups };
}

async function readJsonBody(req, limit = 16 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      throw httpError(413, 'İstek gövdesi çok büyük.');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw httpError(400, 'İstek gövdesi geçerli JSON değil.');
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function handleAi(req, res, operation, originAllowed) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Bu adres yalnızca POST kabul eder.' });
  }
  // Accept Grafana's preflighted JSON requests and local tools without Origin.
  if (!originAllowed) {
    return sendJson(res, 403, { error: 'Bu Origin adresine izin verilmiyor (QUOTA_ALLOWED_ORIGINS).' });
  }
  if (!req.headers['content-type']?.startsWith('application/json')) {
    return sendJson(res, 415, { error: 'Content-Type application/json olmalı.' });
  }
  try {
    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { error: 'İstek gövdesi bir JSON nesnesi olmalı.' });
    }
    const result = await operation(body);
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, err.status ?? 502, { error: err.message });
  }
}

/** The function that answers an AI request, or null when that AI feature is not configured. */
function aiOperation(pathname, advisor, ollama) {
  if (pathname === '/api/ai/advise' && advisor) {
    return (body) => {
      const backend = body.backend || advisor.defaultBackend;
      let connection;
      if (backend === 'ollama' && ollama) {
        connection = ollamaConnection(body.ollama, ollama);
      }
      return advisor.advise(body.prompt, backend, connection);
    };
  }
  if (pathname === '/api/ai/ollama/test' && ollama) {
    return (body) => testOllama(ollamaConnection(body.ollama, ollama));
  }
  return null;
}

async function handleUsage(res, params, cache, store) {
  const available = cache.names();
  const requested = params.get('provider');
  let names = available;
  if (requested) {
    names = requested
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
  }
  const unknown = names.filter((name) => !available.includes(name));
  if (unknown.length) {
    return sendJson(res, 400, { error: `Bilinmeyen sağlayıcı: ${unknown.join(', ')}`, providers: available });
  }

  let refreshMs;
  if (params.has('refreshMinutes')) {
    const interval = Number(params.get('refreshMinutes'));
    const validInterval = Number.isInteger(interval) && interval >= 1 && interval <= 60;
    if (names.length !== 1 || !validInterval) {
      return sendJson(res, 400, {
        error: 'refreshMinutes tek bir sağlayıcı için 1–60 arasında tam sayı olmalı.',
      });
    }
    refreshMs = interval * MINUTE_MS;
  }

  // Grafana queries each provider separately. Local clients can also request a batch.
  const snapshots = await Promise.all(names.map((name) => cache.get(name, refreshMs)));
  return sendJson(res, 200, {
    generatedAt: new Date().toISOString(),
    providers: snapshots.map((snapshot) => withForecasts(snapshot, store)),
  });
}

function history(params, store) {
  const requestedHours = Number(params.get('hours')) || 24;
  const hours = Math.min(requestedHours, MAX_HISTORY_HOURS);
  const since = new Date(Date.now() - hours * 60 * MINUTE_MS).toISOString();
  const provider = params.get('provider') || undefined;
  return { since, readings: store.history({ provider, since }) };
}

export function createApp({ cache, store, allowedOrigins, advisor, ollama }) {
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const originAllowed = !origin || allowedOrigins.includes(origin);
    if (origin && originAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      return res.end();
    }

    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      if (AI_PATHS.includes(pathname)) {
        const operation = aiOperation(pathname, advisor, ollama);
        if (!operation) {
          return sendJson(res, 404, { error: 'Yapay zekâ motoru yapılandırılmamış.' });
        }
        return await handleAi(req, res, operation, originAllowed);
      }
      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'Bu adres yalnızca GET kabul eder.' });
      }

      switch (pathname) {
        case '/api/health':
          return sendJson(res, 200, {
            status: 'ok',
            providers: cache.names(),
            ai: advisor ? { backends: advisor.names(), default: advisor.defaultBackend } : null,
          });
        case '/api/usage':
          return await handleUsage(res, searchParams, cache, store);
        case '/api/history':
          return sendJson(res, 200, history(searchParams, store));
        default:
          return sendJson(res, 404, { error: 'Bulunamadı.' });
      }
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  });
}

export function main() {
  const port = Number(process.env.QUOTA_PORT) || 8787;
  // Docker sets 0.0.0.0 inside the container and publishes the port only on the host's 127.0.0.1.
  const host = process.env.QUOTA_HOST || '127.0.0.1';
  const allowedOrigins = (process.env.QUOTA_ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000').split(',');
  const store = new ReadingStore(process.env.QUOTA_DB || join(ROOT, 'data', 'quota.sqlite'));
  const claudeCwd = process.env.CLAUDE_USAGE_CWD || resolve(ROOT, '..');

  // Default intervals are repeated in the data source's QueryEditor (defaultMinutes) and the READMEs.
  const cache = new ProviderCache({
    store,
    providers: {
      claude: { read: () => readInWorker('claude', { cwd: claudeCwd }), ttlMs: minutesFromEnv('CLAUDE_REFRESH_MIN', 15) },
      codex: { read: () => readInWorker('codex'), ttlMs: minutesFromEnv('CODEX_REFRESH_MIN', 5) },
      antigravity: { read: () => readInWorker('antigravity'), ttlMs: minutesFromEnv('ANTIGRAVITY_REFRESH_MIN', 10) },
    },
    // One line per CLI run, so it is visible that reads stop when no dashboard is open.
    onRead: (name, ms) => console.log(`[${clock()}] ${name}: kota okundu (${(ms / 1000).toFixed(1)} sn)`),
    onError: (name, err) => console.error(`[${clock()}] ${name}: okuma başarısız: ${err.message}`),
  });

  const ollama = {
    url: process.env.OLLAMA_URL || OLLAMA_DEFAULTS.url,
    model: process.env.OLLAMA_MODEL || OLLAMA_DEFAULTS.model,
  };
  const advisor = new Advisor({
    defaultBackend: process.env.AI_BACKEND || 'codex',
    backends: {
      codex: (prompt) => askCodex(prompt),
      ollama: askOllama,
    },
  });

  // Bind to loopback only: the service runs local CLIs with the user's accounts.
  createApp({ cache, store, allowedOrigins, advisor, ollama }).listen(port, host, () => {
    console.log(`quota-service listening on http://${host}:${port}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

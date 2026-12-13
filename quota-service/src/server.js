import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { ProviderCache } from './cache.js';
import { ReadingStore } from './store.js';
import { forecastWindow } from './forecast.js';
import { readInWorker } from './provider-worker.js';
import { Advisor, askCodex, askOllama } from './ai.js';
import { TaskTracker } from './tasks.js';
import { askAntigravityTask, askClaudeTask } from './task-models.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MINUTE_MS = 60000;
const minutes = (envName, fallback) => (Number(process.env[envName]) || fallback) * MINUTE_MS;
const clock = () => new Date().toLocaleTimeString('tr-TR');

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
      throw Object.assign(new Error('Request body too large'), { status: 413 });
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('Body is not valid JSON'), { status: 400 });
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readObjectRequest(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw Object.assign(new Error('Content-Type must be application/json'), { status: 415 });
  }
  const body = await readJsonBody(req);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('Body must be a JSON object'), { status: 400 });
  }
  return body;
}

async function handleAiRequest(req, res, advisor, originAllowed, isTask) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Use POST' });
  }
  if (!advisor) {
    return sendJson(res, 404, { error: 'AI is not configured' });
  }
  // Answers spend quota. Accept Grafana's preflighted JSON requests and local tools without Origin.
  if (!originAllowed) {
    return sendJson(res, 403, { error: 'Origin not allowed' });
  }
  try {
    const body = await readObjectRequest(req);
    if (body.backend !== undefined && typeof body.backend !== 'string') {
      return sendJson(res, 400, { error: 'backend must be a string' });
    }
    const result = isTask ? await advisor.runTask(body) : await advisor.advise(body.prompt, body.backend || undefined);
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, err.status ?? 502, { error: err.message });
  }
}

async function handleTasks(req, res, tasks, originAllowed, isEvent) {
  if (!tasks) {
    return sendJson(res, 404, { error: 'Görev takibi yapılandırılmadı.' });
  }
  // The loopback-only event endpoint accepts updates from local client hooks, not browsers.
  if (!originAllowed || (isEvent && req.headers.origin)) {
    return sendJson(res, 403, { error: 'Origin not allowed' });
  }
  if (!isEvent && req.method === 'GET') {
    return sendJson(res, 200, tasks.list());
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const body = await readObjectRequest(req);
  return isEvent ? sendJson(res, 200, tasks.recordEvent(body)) : sendJson(res, 202, tasks.start(body));
}

async function handleUsage(res, params, cache, store) {
  const available = cache.names();
  const requested = params.get('provider');
  const names = requested ? requested.split(',').map((name) => name.trim()).filter(Boolean) : available;
  const unknown = names.filter((name) => !available.includes(name));
  if (unknown.length) {
    return sendJson(res, 400, { error: `Unknown provider: ${unknown.join(', ')}`, providers: available });
  }

  let refreshMs;
  if (params.has('refreshMinutes')) {
    const interval = Number(params.get('refreshMinutes'));
    const validInterval = Number.isInteger(interval) && interval >= 1 && interval <= 60;
    if (names.length !== 1 || !validInterval) {
      return sendJson(res, 400, {
        error: 'refreshMinutes must be a whole number from 1 to 60 for a single provider',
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
  const hours = Math.min(Number(params.get('hours')) || 24, 24 * 14);
  const since = new Date(Date.now() - hours * 60 * MINUTE_MS).toISOString();
  const provider = params.get('provider') || undefined;
  return { since, readings: store.history({ provider, since }) };
}

export function createApp({ cache, store, allowedOrigins, advisor, tasks }) {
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
      if (pathname === '/api/ai/advise' || pathname === '/api/ai/task') {
        return await handleAiRequest(req, res, advisor, originAllowed, pathname === '/api/ai/task');
      }
      if (pathname === '/api/tasks' || pathname === '/api/tasks/events') {
        return await handleTasks(req, res, tasks, originAllowed, pathname === '/api/tasks/events');
      }
      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'Method not allowed' });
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
          return sendJson(res, 404, { error: 'Not found' });
      }
    } catch (err) {
      return sendJson(res, err.status ?? 500, { error: err.message });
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
  const backends = {
    codex: (prompt) => askCodex(prompt),
    ollama: (prompt) => askOllama(prompt, ollama),
  };
  const advisor = new Advisor({
    defaultBackend: process.env.AI_BACKEND || 'codex',
    backends,
    taskBackends: {
      ...backends,
      claude: (prompt) => askClaudeTask(prompt),
      antigravity: (prompt) => askAntigravityTask(prompt),
    },
  });
  const tasks = new TaskTracker({ db: store.db, advisor });

  // Bind to loopback only: the service runs local CLIs with the user's accounts.
  createApp({ cache, store, allowedOrigins, advisor, tasks }).listen(port, '127.0.0.1', () => {
    tasks.recover();
    console.log(`quota-service listening on http://127.0.0.1:${port}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}

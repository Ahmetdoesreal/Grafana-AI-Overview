import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCommand } from './run.js';

export const MAX_PROMPT_CHARS = 4000;

/**
 * Instructions wrapped around the panel's text. The panel builds the quota summary from the data
 * Grafana gave it; the service only adds the role and hands it to the chosen model.
 */
export function wrapPrompt(panelText) {
  return [
    'Sen bir yapay zekâ kota danışmanısın. Aşağıdaki veri bir Grafana panelinden geldi:',
    'kullanıcının Claude, ChatGPT/Codex ve Antigravity hesaplarındaki 5 saatlik ve haftalık kota durumu.',
    '',
    'Kurallar:',
    '- Türkçe, en fazla 4 kısa cümle yaz. Esprili olabilirsin ama sayılar doğru olsun.',
    '- Yalnızca verideki sayıları kullan; veride olmayan bir değer uydurma.',
    '- Şu an hangi aracı kullanmanın mantıklı olduğunu ve hangisinin kotasının erken biteceğini söyle.',
    '- Komut çalıştırma, dosya okuma; sadece cevabı yaz.',
    '',
    '<panel_verisi>',
    panelText,
    '</panel_verisi>',
  ].join('\n');
}

/** Ask Codex non-interactively: read-only sandbox, empty scratch folder, nothing saved. */
export async function askCodex(prompt, { timeoutMs = 90000 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'quota-ai-'));
  const out = join(dir, 'answer.txt');
  try {
    await runCommand(
      'codex',
      [
        'exec',
        '--sandbox', 'read-only',
        '--skip-git-repo-check',
        '--ephemeral',
        '--ignore-user-config',
        '--color', 'never',
        '-c', 'model_reasoning_effort=low',
        '-C', dir,
        '-o', out,
        '-',
      ],
      { input: prompt, timeoutMs, cwd: dir }
    );
    const text = (await readFile(out, 'utf8')).trim();
    if (!text) {
      throw new Error('Codex returned an empty answer');
    }
    return { text, model: 'codex' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Ask a local Ollama model through its HTTP API. */
export async function askOllama(prompt, { url = 'http://127.0.0.1:11434', model = 'qwen2.5:3b', timeoutMs = 90000, fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(`${url.replace(/\/+$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, stream: false, options: { temperature: 0.7 } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new Error(`Ollama is not reachable at ${url}: ${err.message}`);
  }
  if (!res.ok) {
    throw new Error(`Ollama returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const body = await res.json();
  const text = (body.response ?? '').trim();
  if (!text) {
    throw new Error('Ollama returned an empty answer');
  }
  return { text, model: body.model ?? model };
}

/**
 * Advice endpoint logic: picks the backend, answers repeated identical questions from a short
 * cache, and lets only one question per backend run at a time (each one spends real quota).
 */
export class Advisor {
  constructor({ backends, defaultBackend, cacheMs = 120000, now = () => Date.now() }) {
    this.backends = backends; // { name: (prompt) => Promise<{text, model}> }
    this.defaultBackend = defaultBackend;
    this.cacheMs = cacheMs;
    this.now = now;
    this.cache = new Map(); // key -> { at, result }
    this.inflight = new Map(); // backend -> Promise
  }

  names() {
    return Object.keys(this.backends);
  }

  async advise(panelText, backend = this.defaultBackend) {
    if (typeof panelText !== 'string' || !panelText.trim()) {
      throw Object.assign(new Error('prompt is required'), { status: 400 });
    }
    if (panelText.length > MAX_PROMPT_CHARS) {
      throw Object.assign(new Error(`prompt is longer than ${MAX_PROMPT_CHARS} characters`), { status: 400 });
    }
    const ask = this.backends[backend];
    if (!ask) {
      throw Object.assign(new Error(`Unknown AI backend: ${backend}. Available: ${this.names().join(', ')}`), { status: 400 });
    }

    const key = `${backend}\n${panelText}`;
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.at < this.cacheMs) {
      return { ...cached.result, cached: true };
    }
    if (this.inflight.has(backend)) {
      throw Object.assign(new Error(`${backend} is already answering a question; try again in a moment`), { status: 429 });
    }

    const started = this.now();
    const run = ask(wrapPrompt(panelText))
      .then(({ text, model }) => ({
        backend,
        model,
        text,
        createdAt: new Date(this.now()).toISOString(),
        durationMs: this.now() - started,
        cached: false,
      }))
      .finally(() => this.inflight.delete(backend));
    this.inflight.set(backend, run);

    const result = await run;
    this.cache.set(key, { at: this.now(), result });
    return result;
  }
}

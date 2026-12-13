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
        '-c', 'features.shell_tool=false',
        '-c', 'features.view_image=false',
        '-c', 'web_search="disabled"',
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
export async function askOllama(prompt, options = {}) {
  const {
    url = 'http://127.0.0.1:11434',
    model = 'qwen2.5:3b',
    timeoutMs = 90000,
    fetchImpl = fetch,
  } = options;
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

function validatePrompt(panelText) {
  if (typeof panelText !== 'string' || !panelText.trim()) {
    throw Object.assign(new Error('prompt is required'), { status: 400 });
  }
  if (panelText.length > MAX_PROMPT_CHARS) {
    const message = `prompt is longer than ${MAX_PROMPT_CHARS} characters`;
    throw Object.assign(new Error(message), { status: 400 });
  }
}

function normalizeVerification(verification) {
  if (verification == null) {
    return null;
  }
  const { arrayField, itemCount } = verification;
  if (typeof arrayField !== 'string' || !arrayField.trim() || arrayField.length > 80) {
    throw Object.assign(new Error('JSON liste alanı 1–80 karakter olmalı.'), { status: 400 });
  }
  if (!Number.isInteger(itemCount) || itemCount < 1 || itemCount > 20) {
    throw Object.assign(new Error('Öğe sayısı 1–20 arasında bir tam sayı olmalı.'), { status: 400 });
  }
  return { arrayField: arrayField.trim(), itemCount };
}

function wrapTaskPrompt(prompt, verification) {
  const instructions = ['Yalnızca verilen metin üzerinden görevi yanıtla. Komut çalıştırma ve harici kaynak kullanma.'];
  if (verification) {
    const { arrayField, itemCount } = verification;
    instructions.push(
      `Yanıt yalnızca geçerli bir JSON nesnesi olsun. ${JSON.stringify(arrayField)} alanı tam ${itemCount} öğeli bir liste olsun.`
    );
  }
  return [...instructions, '', 'Görev:', prompt].join('\n');
}

function verifyTaskAnswer(text, { arrayField, itemCount }) {
  const fencedJson = text.match(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i);
  let value;
  try {
    value = JSON.parse(fencedJson?.[1] ?? text);
  } catch {
    return { validJson: false, itemCountMatches: false };
  }
  const isObject = value && typeof value === 'object' && !Array.isArray(value);
  const list = isObject && Object.hasOwn(value, arrayField) ? value[arrayField] : undefined;
  return { validJson: true, itemCountMatches: Array.isArray(list) && list.length === itemCount };
}

/**
 * Advice and task requests share one active request per backend. Advice also uses a short cache.
 */
export class Advisor {
  constructor({ backends, taskBackends = backends, defaultBackend, cacheMs = 120000, now = () => Date.now() }) {
    this.backends = backends; // { name: (prompt) => Promise<{text, model}> }
    this.taskBackends = taskBackends;
    this.defaultBackend = defaultBackend;
    this.cacheMs = cacheMs;
    this.now = now;
    this.cache = new Map(); // key -> { at, result }
    this.busyBackends = new Set();
  }

  names() {
    return Object.keys(this.backends);
  }

  taskNames() {
    return Object.keys(this.taskBackends);
  }

  isBusy(backend) {
    return this.busyBackends.has(backend);
  }

  async advise(panelText, backend = this.defaultBackend) {
    validatePrompt(panelText);
    const key = `${backend}\n${panelText}`;
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.at < this.cacheMs) {
      return { ...cached.result, cached: true };
    }
    const answer = await this.#run(backend, this.#getBackend(this.backends, backend), wrapPrompt(panelText));
    const result = { ...answer, cached: false };
    this.cache.set(key, { at: Date.parse(answer.createdAt), result });
    return result;
  }

  prepareTask({ prompt, verification: requestedVerification, backend = this.defaultBackend }) {
    validatePrompt(prompt);
    const verification = normalizeVerification(requestedVerification);
    const ask = this.#getBackend(this.taskBackends, backend);
    const text = prompt.trim();
    return {
      backend,
      prompt: text,
      run: async () => {
        const answer = await this.#run(backend, ask, wrapTaskPrompt(text, verification));
        return { ...answer, verification: verification ? verifyTaskAnswer(answer.text, verification) : null };
      },
    };
  }

  async runTask(request) {
    return this.prepareTask(request).run();
  }

  #getBackend(backends, backend) {
    if (typeof backend !== 'string') {
      throw Object.assign(new Error('backend must be a string'), { status: 400 });
    }
    if (!Object.hasOwn(backends, backend) || typeof backends[backend] !== 'function') {
      const message = `Unknown AI backend: ${backend}. Available: ${Object.keys(backends).join(', ')}`;
      throw Object.assign(new Error(message), { status: 400 });
    }
    return backends[backend];
  }

  async #run(backend, ask, prompt) {
    if (this.isBusy(backend)) {
      const message = `${backend} is already answering a question; try again in a moment`;
      throw Object.assign(new Error(message), { status: 429 });
    }

    const started = this.now();
    this.busyBackends.add(backend);
    try {
      const { text, model } = await ask(prompt);
      const finished = this.now();
      return {
        backend,
        model,
        text,
        createdAt: new Date(finished).toISOString(),
        durationMs: finished - started,
      };
    } finally {
      this.busyBackends.delete(backend);
    }
  }
}

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { httpError } from './errors.js';
import { OLLAMA_DEFAULTS } from './ollama.js';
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
    'Veri okuma kuralları:',
    '- "%0 kullanıldı" kota tamamen boş (%100 kaldı, kullanılabilir) demektir; "%100 kullanıldı" kota tükendi (%0 kaldı, sıfırlanana kadar kullanılamaz) demektir.',
    '- "sıfırlanmaya ..." kotanın yenileneceği zamandır. "tahmin: ... civarı biter" yazan pencere sıfırlanmadan önce erken bitme riski taşır.',
    '',
    'Kurallar:',
    '- Türkçe, en fazla 4 kısa cümle yaz. Esprili olabilirsin ama sayılar ve tahminler birebir doğru olsun.',
    '- Yalnızca verideki sayıları kullan; araçların kotalarını ve tahmin tarihlerini birbirine karıştırma.',
    '- Şu an kotası en boş olan hangi aracı kullanmanın mantıklı olduğunu ve hangi aracın kotasının tükendiğini ya da erken biteceğini söyle.',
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
      throw new Error('Codex boş bir yanıt döndürdü.');
    }
    return { text, model: 'codex' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Ask a local Ollama model through its HTTP API. */
export async function askOllama(prompt, options = {}) {
  const {
    url = OLLAMA_DEFAULTS.url,
    model = OLLAMA_DEFAULTS.model,
    timeoutMs = 90000,
    fetchImpl = fetch,
  } = options;
  let res;
  try {
    res = await fetchImpl(`${url.replace(/\/+$/, '')}/api/generate`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, stream: false, think: false, options: { temperature: 0.4 } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new Error(`Ollama'ya ulaşılamadı (${url}). ${err.message}`, { cause: err });
  }
  if (!res.ok) {
    throw new Error(`Ollama ${res.status} döndürdü: ${(await res.text()).slice(0, 200)}`);
  }
  const body = await res.json();
  const text = (body.response ?? '').trim();
  if (!text) {
    throw new Error('Ollama boş bir yanıt döndürdü.');
  }
  return { text, model: body.model ?? model };
}

function validatePrompt(panelText) {
  if (typeof panelText !== 'string' || !panelText.trim()) {
    throw httpError(400, 'Soru (prompt) boş olamaz.');
  }
  if (panelText.length > MAX_PROMPT_CHARS) {
    throw httpError(400, `Soru ${MAX_PROMPT_CHARS} karakterden uzun olamaz.`);
  }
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
    this.busyBackends = new Set();
  }

  names() {
    return Object.keys(this.backends);
  }

  async advise(panelText, backend = this.defaultBackend, connection) {
    validatePrompt(panelText);
    const ask = this.backends[backend];
    if (!Object.hasOwn(this.backends, backend) || !ask) {
      throw httpError(400, `Bilinmeyen yapay zekâ motoru: ${backend}. Seçenekler: ${this.names().join(', ')}`);
    }

    const key = JSON.stringify([backend, connection?.url, connection?.model, panelText]);
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.at < this.cacheMs) {
      return { ...cached.result, cached: true };
    }
    if (this.busyBackends.has(backend)) {
      throw httpError(429, `${backend} şu an başka bir soruyu yanıtlıyor. Biraz sonra tekrar deneyin.`);
    }

    const started = this.now();
    this.busyBackends.add(backend);
    try {
      const { text, model } = await ask(wrapPrompt(panelText), connection);
      const finished = this.now();
      const result = {
        backend,
        model,
        text,
        createdAt: new Date(finished).toISOString(),
        durationMs: finished - started,
        cached: false,
      };
      this.cache.set(key, { at: finished, result });
      return result;
    } finally {
      this.busyBackends.delete(backend);
    }
  }
}

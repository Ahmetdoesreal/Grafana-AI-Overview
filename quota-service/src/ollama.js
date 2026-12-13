import { isIP } from 'node:net';
import { httpError } from './errors.js';

/** Used when OLLAMA_URL / OLLAMA_MODEL are unset. Keep in step with quota-service/README.md. */
export const OLLAMA_DEFAULTS = { url: 'http://127.0.0.1:11434', model: 'qwen2.5:3b' };

function isLocalHost(hostname) {
  if (hostname === 'localhost' || hostname === '[::1]') {
    return true;
  }
  const host = hostname.replace(/^\[|\]$/g, ''); // URL keeps IPv6 addresses in brackets
  if (isIP(host) === 6) {
    // IPv6 unique local addresses (fc00::/7) are the private-network range.
    return /^f[cd]/i.test(host);
  }
  if (isIP(host) !== 4) {
    return false;
  }
  const [first, second] = host.split('.').map(Number);
  return (
    first === 127 ||
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

function connectionField(value, maxLength, label) {
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'string' || value.length > maxLength) {
    throw httpError(400, `Geçersiz ${label}.`);
  }
  return value.trim();
}

/** Keep request overrides on the local network. The operator can configure other hosts in OLLAMA_URL. */
export function ollamaConnection(input = {}, defaults) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw httpError(400, 'Geçersiz Ollama bağlantı ayarı.');
  }
  const override = connectionField(input.url, 2048, 'Ollama API adresi').replace(/\/+$/, '');
  const model = connectionField(input.model, 200, 'Ollama model adı') || defaults.model;
  const configuredUrl = defaults.url.replace(/\/+$/, '');
  if (!override || override === configuredUrl) {
    return { url: configuredUrl, model };
  }

  const url = URL.parse(override);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    !isLocalHost(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw httpError(
      400,
      'Ollama için yerel bir HTTP(S) adresi girin (ör. http://192.168.1.10:11434). Diğer adresler için OLLAMA_URL kullanın.'
    );
  }
  return { url: url.origin, model };
}

/** Ollama lists "qwen2.5" as "qwen2.5:latest". A name with a tag ("qwen2.5:3b", "user/model:tag") stays the same. */
function withDefaultTag(model) {
  const nameWithoutNamespace = model.split('/').at(-1);
  if (nameWithoutNamespace.includes(':')) {
    return model;
  }
  return `${model}:latest`;
}

/** Check the installed model list without loading weights or generating a reply. */
export async function testOllama({ url, model }) {
  let body;
  try {
    const res = await fetch(`${url}/api/tags`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    body = await res.json();
  } catch (error) {
    throw new Error(`Ollama API'ye ulaşılamadı (${url}). ${error.message}`, { cause: error });
  }
  if (!Array.isArray(body?.models)) {
    throw new Error('Ollama API geçerli bir model listesi döndürmedi.');
  }
  const names = new Set([model, withDefaultTag(model)]);
  const installed = body.models.some((item) => names.has(item?.model) || names.has(item?.name));
  if (!installed) {
    throw httpError(404, `${model} bu Ollama sunucusunda yüklü değil.`);
  }
  return { status: 'ok', url, model };
}

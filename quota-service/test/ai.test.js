import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Advisor, askOllama, wrapPrompt, MAX_PROMPT_CHARS } from '../src/ai.js';
import { ProviderCache } from '../src/cache.js';
import { createApp } from '../src/server.js';

test('wrapPrompt puts the panel text inside the data block', () => {
  const p = wrapPrompt('Codex haftalık: %52');
  assert.match(p, /<panel_verisi>\nCodex haftalık: %52\n<\/panel_verisi>/);
  assert.match(p, /Türkçe/);
});

test('advisor: uses the default backend, caches identical questions', async () => {
  let calls = 0;
  let t = 0;
  const advisor = new Advisor({
    defaultBackend: 'fake',
    now: () => t,
    backends: { fake: async (prompt) => { calls++; return { text: `cevap ${calls}`, model: 'fake-1', prompt }; } },
  });
  const a = await advisor.advise('veri');
  assert.equal(a.backend, 'fake');
  assert.equal(a.text, 'cevap 1');
  assert.equal(a.cached, false);
  const b = await advisor.advise('veri');
  assert.equal(b.cached, true);
  assert.equal(calls, 1);
  t += 121000;
  await advisor.advise('veri');
  assert.equal(calls, 2);
});

test('advisor: rejects bad input and a second question while one is running', async () => {
  let release;
  const advisor = new Advisor({
    defaultBackend: 'slow',
    backends: { slow: () => new Promise((r) => (release = () => r({ text: 'ok', model: 'm' }))) },
  });
  await assert.rejects(advisor.advise(''), { status: 400 });
  await assert.rejects(advisor.advise('x'.repeat(MAX_PROMPT_CHARS + 1)), { status: 400 });
  await assert.rejects(advisor.advise('x', 'nope'), { status: 400 });
  const first = advisor.advise('bir');
  await assert.rejects(advisor.advise('iki'), { status: 429 });
  release();
  assert.equal((await first).text, 'ok');
});

test('askOllama: posts to /api/generate and returns the response text', async () => {
  let sent;
  const fetchImpl = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ model: 'qwen2.5:3b', response: '  Codex yavaşla.  ' }) };
  };
  const r = await askOllama('soru', { url: 'http://h:1/', model: 'qwen2.5:3b', fetchImpl });
  assert.equal(sent.url, 'http://h:1/api/generate');
  assert.equal(sent.body.stream, false);
  assert.deepEqual(r, { text: 'Codex yavaşla.', model: 'qwen2.5:3b' });
});

test('http: /api/ai/advise checks origin and content type, then answers', async () => {
  const advisor = new Advisor({ defaultBackend: 'fake', backends: { fake: async () => ({ text: 'Claude kullan.', model: 'f' }) } });
  const cache = new ProviderCache({ providers: {} });
  const server = createApp({ cache, store: null, allowedOrigins: ['http://localhost:3000'], advisor }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/api/ai/advise`;
  const post = (headers, body) => fetch(url, { method: 'POST', headers, body });
  try {
    const ok = await post({ Origin: 'http://localhost:3000', 'Content-Type': 'application/json' }, JSON.stringify({ prompt: 'veri' }));
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).text, 'Claude kullan.');

    assert.equal((await post({ Origin: 'http://evil.example', 'Content-Type': 'application/json' }, '{"prompt":"x"}')).status, 403);
    assert.equal((await post({ Origin: 'http://localhost:3000', 'Content-Type': 'text/plain' }, '{"prompt":"x"}')).status, 415);
    assert.equal((await post({ 'Content-Type': 'application/json' }, 'nope')).status, 400);
    assert.equal((await fetch(url)).status, 405);
  } finally {
    server.close();
  }
});

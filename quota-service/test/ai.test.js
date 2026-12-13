import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Advisor, askOllama, wrapPrompt, MAX_PROMPT_CHARS } from '../src/ai.js';
import { ProviderCache } from '../src/cache.js';
import { createApp } from '../src/server.js';

test('wrapPrompt puts the panel text inside the data block', () => {
  const prompt = wrapPrompt('Codex haftalık: %52');
  assert.match(prompt, /<panel_verisi>\nCodex haftalık: %52\n<\/panel_verisi>/);
  assert.match(prompt, /Türkçe/);
});

test('advisor: uses the default backend, caches identical questions', async () => {
  let calls = 0;
  let now = 0;
  const advisor = new Advisor({
    defaultBackend: 'fake',
    now: () => now,
    backends: {
      fake: async () => {
        calls++;
        return { text: `cevap ${calls}`, model: 'fake-1' };
      },
    },
  });
  const first = await advisor.advise('veri');
  assert.equal(first.backend, 'fake');
  assert.equal(first.text, 'cevap 1');
  assert.equal(first.cached, false);
  const repeated = await advisor.advise('veri');
  assert.equal(repeated.cached, true);
  assert.equal(calls, 1);
  now += 121000;
  await advisor.advise('veri');
  assert.equal(calls, 2);
});

test('advisor: rejects bad input and a second question while one is running', async () => {
  const pending = Promise.withResolvers();
  const advisor = new Advisor({
    defaultBackend: 'slow',
    backends: { slow: () => pending.promise },
  });
  await assert.rejects(advisor.advise(''), { status: 400 });
  await assert.rejects(advisor.advise('x'.repeat(MAX_PROMPT_CHARS + 1)), { status: 400 });
  await assert.rejects(advisor.advise('x', 'nope'), { status: 400 });
  await assert.rejects(advisor.advise('x', 'toString'), { status: 400 });
  const first = advisor.advise('bir');
  await assert.rejects(advisor.advise('iki'), { status: 429 });
  await assert.rejects(advisor.runTask({ prompt: 'üç' }), { status: 429 });
  pending.resolve({ text: 'ok', model: 'm' });
  assert.equal((await first).text, 'ok');
});

test('tasks report JSON syntax and item count independently', async () => {
  const replies = ['```json\n{"oneriler":["a","b","c"]}\n```', '{"oneriler":["a"]}', 'geçersiz', 'Düz metin yanıtı'];
  const prompts = [];
  const advisor = new Advisor({
    defaultBackend: 'fake',
    backends: {
      fake: async (prompt) => {
        prompts.push(prompt);
        return { text: replies.shift(), model: 'demo' };
      },
    },
  });
  const request = { prompt: 'Üç öneri yaz.', verification: { arrayField: 'oneriler', itemCount: 3 } };
  const complete = await advisor.runTask(request);
  assert.deepEqual(complete.verification, { validJson: true, itemCountMatches: true });
  assert.match(prompts[0], /"oneriler" alanı tam 3 öğeli/);
  assert.match(prompts[0], /Üç öneri yaz\./);
  assert.equal(complete.model, 'demo');
  assert.ok(complete.durationMs >= 0);
  assert.deepEqual((await advisor.runTask(request)).verification, { validJson: true, itemCountMatches: false });
  assert.deepEqual((await advisor.runTask(request)).verification, { validJson: false, itemCountMatches: false });
  assert.equal((await advisor.runTask({ prompt: 'Düz metin' })).verification, null);
  await assert.rejects(advisor.runTask({ ...request, verification: { arrayField: ' ', itemCount: 3 } }), { status: 400 });
  await assert.rejects(advisor.runTask({ ...request, verification: { arrayField: 'oneriler', itemCount: 2.5 } }), { status: 400 });
  assert.equal(prompts.length, 4);
});

test('askOllama: posts to /api/generate and returns the response text', async () => {
  let sent;
  const fetchImpl = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ model: 'qwen2.5:3b', response: '  Codex yavaşla.  ' }) };
  };
  const result = await askOllama('soru', { url: 'http://h:1/', model: 'qwen2.5:3b', fetchImpl });
  assert.equal(sent.url, 'http://h:1/api/generate');
  assert.equal(sent.body.stream, false);
  assert.deepEqual(result, { text: 'Codex yavaşla.', model: 'qwen2.5:3b' });
});

test('http: /api/ai/advise checks origin and content type, then answers', async () => {
  const advisor = new Advisor({
    defaultBackend: 'fake',
    backends: { fake: async () => ({ text: 'Claude kullan.', model: 'f' }) },
  });
  const cache = new ProviderCache({ providers: {} });
  const server = createApp({ cache, store: null, allowedOrigins: ['http://localhost:3000'], advisor }).listen(
    0,
    '127.0.0.1'
  );
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/ai/advise`;
  const headers = { Origin: 'http://localhost:3000', 'Content-Type': 'application/json' };
  const post = (overrides, body = JSON.stringify({ prompt: 'veri' })) =>
    fetch(url, { method: 'POST', headers: { ...headers, ...overrides }, body });
  try {
    const ok = await post({});
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).text, 'Claude kullan.');

    assert.equal((await post({ Origin: 'http://evil.example' })).status, 403);
    assert.equal((await post({ 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await post({}, 'nope')).status, 400);
    assert.equal((await fetch(url)).status, 405);
  } finally {
    server.close();
  }
});

test('http: /api/ai/task validates requests and returns the task answer and checks', async () => {
  const advisor = new Advisor({
    defaultBackend: 'fake',
    backends: { fake: async () => ({ text: '{"bulgular":["a","b"]}', model: 'f' }) },
  });
  const server = createApp({ allowedOrigins: ['http://localhost:3000'], advisor }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/ai/task`;
  const request = { prompt: 'İki bulgu yaz.', verification: { arrayField: 'bulgular', itemCount: 2 } };
  const post = (body, origin = 'http://localhost:3000') => fetch(url, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  try {
    const response = await post(request);
    assert.equal(response.status, 200);
    const { text, verification } = await response.json();
    assert.equal(text, '{"bulgular":["a","b"]}');
    assert.deepEqual(verification, { validJson: true, itemCountMatches: true });
    assert.equal((await post(request, 'http://other.example')).status, 403);
    assert.equal((await post({ ...request, backend: 'unknown' })).status, 400);
    assert.equal((await post({ ...request, prompt: ' ' })).status, 400);
    assert.equal((await post(null)).status, 400);
    assert.equal((await fetch(url)).status, 405);
  } finally {
    server.close();
  }
});

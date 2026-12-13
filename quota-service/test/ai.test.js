import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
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
  pending.resolve({ text: 'ok', model: 'm' });
  assert.equal((await first).text, 'ok');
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
  assert.equal(sent.body.think, false);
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

test('http: Ollama settings test model availability and also apply when generating advice', async (t) => {
  const downloaded = 'qwen3.5:9b-mtp-nvfp4';
  const requestedModels = [];
  const localOllama = http
    .createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && req.url === '/api/tags') {
        return res.end(JSON.stringify({ models: [{ name: downloaded }, { name: 'demo:latest' }] }));
      }
      if (req.method === 'POST' && req.url === '/api/generate') {
        const chunks = [];
        for await (const chunk of req) {
          chunks.push(chunk);
        }
        const { model } = JSON.parse(Buffer.concat(chunks));
        requestedModels.push(model);
        return res.end(JSON.stringify({ model, response: 'Kota yorumu.' }));
      }
      res.writeHead(404).end();
    })
    .listen(0, '127.0.0.1');
  t.after(() => localOllama.close());
  await once(localOllama, 'listening');

  const url = `http://127.0.0.1:${localOllama.address().port}`;
  const origin = 'http://localhost:3000';
  const advisor = new Advisor({ defaultBackend: 'ollama', backends: { ollama: askOllama } });
  const app = createApp({ allowedOrigins: [origin], advisor, ollama: { url, model: 'demo' } }).listen(0, '127.0.0.1');
  t.after(() => app.close());
  await once(app, 'listening');

  const post = (path, body, sender = origin) =>
    fetch(`http://127.0.0.1:${app.address().port}/api/ai/${path}`, {
      method: 'POST',
      headers: { Origin: sender, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const testPath = 'ollama/test';
  const success = await post(testPath, { ollama: { url: `${url}/`, model: downloaded } });
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { status: 'ok', url, model: downloaded });
  assert.equal((await post(testPath, {})).status, 200);
  assert.equal((await post(testPath, { ollama: { model: 'missing:1' } })).status, 404);
  assert.equal((await post(testPath, { ollama: { url: 'http://example.org' } })).status, 400);
  assert.equal((await post(testPath, {}, 'https://outside.example')).status, 403);
  assert.deepEqual(requestedModels, []);

  const advice = await post('advise', { prompt: 'veri', ollama: { url, model: downloaded } });
  assert.equal(advice.status, 200);
  assert.equal((await advice.json()).model, downloaded);
  const differentModel = await post('advise', { prompt: 'veri', ollama: { model: 'demo' } });
  assert.equal(differentModel.status, 200);
  assert.equal((await differentModel.json()).model, 'demo');
  assert.deepEqual(requestedModels, [downloaded, 'demo']);
});

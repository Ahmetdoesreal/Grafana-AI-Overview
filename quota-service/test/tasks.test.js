import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Advisor } from '../src/ai.js';
import { createApp } from '../src/server.js';
import { hookConfig, toTaskEvent } from '../src/task-hooks.js';
import { askAntigravityTask, askClaudeTask } from '../src/task-models.js';
import { TaskTracker } from '../src/tasks.js';

test('task HTTP endpoint starts different models concurrently and saves their results', async () => {
  const codex = Promise.withResolvers();
  const claude = Promise.withResolvers();
  const backends = { codex: () => codex.promise };
  const advisor = new Advisor({ backends, taskBackends: { ...backends, claude: () => claude.promise } });
  const db = new DatabaseSync(':memory:');
  const tasks = new TaskTracker({ db, advisor });
  const server = createApp({ tasks, allowedOrigins: ['http://localhost:3000'] }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/tasks`;
  const post = (path, body, origin) => fetch(url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify(body),
  });
  try {
    const first = await post('', { prompt: 'Kod özeti', backend: 'codex' });
    const second = await post('', { prompt: 'Belge özeti', backend: 'claude' });
    assert.equal(first.status, 202);
    assert.equal(second.status, 202);
    assert.equal((await post('', { prompt: 'Başka bir iş', backend: 'codex' })).status, 429);
    const list = await (await fetch(url)).json();
    assert.deepEqual(list.backends, ['codex', 'claude']);
    assert.deepEqual(list.tasks.map((task) => task.status), ['running', 'running']);
    const event = { backend: 'codex', sessionId: 'client-1', type: 'waiting' };
    assert.equal((await post('/events', event, 'http://localhost:3000')).status, 403);
    assert.equal((await post('/events', event)).status, 200);
    codex.resolve({ model: 'codex', text: 'Kod özeti hazır.' });
    claude.reject(new Error('Claude kullanılamıyor.'));
    await setImmediate();
    const completed = await (await fetch(url)).json();
    assert.equal(completed.tasks.find((task) => task.title === 'Kod özeti').result.text, 'Kod özeti hazır.');
    assert.equal(completed.tasks.find((task) => task.title === 'Belge özeti').status, 'failed');
    assert.equal(completed.tasks.find((task) => task.source === 'client').status, 'waiting');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test('external events keep one record per active session and ignore late updates after completion', () => {
  const db = new DatabaseSync(':memory:');
  const advisor = new Advisor({ backends: {} });
  let now = 1000;
  const tasks = new TaskTracker({ db, advisor, now: () => now });
  const update = (type, occurredAt = ++now) => tasks.recordEvent({ backend: 'codex', sessionId: 'session-1', type, occurredAt });
  const first = update('start');
  assert.equal(update('waiting').id, first.id);
  assert.equal(update('progress', now - 2).status, 'waiting');
  assert.equal(update('completed').status, 'completed');
  assert.equal(update('progress').status, 'completed');
  assert.notEqual(update('start').id, first.id);
  assert.equal(tasks.list().tasks.length, 2);
  db.close();
});

test('client projectors translate lifecycle events without forwarding conversation contents', () => {
  assert.deepEqual(toTaskEvent('codex', {
    hook_event_name: 'PreToolUse', session_id: 'codex-1', tool_name: 'apply_patch',
    tool_input: 'private request', transcript_path: 'private path',
  }, 100), {
    backend: 'codex', sessionId: 'codex-1', type: 'progress', stage: 'Dosyalar düzenleniyor', occurredAt: 100,
  });
  assert.equal(toTaskEvent('claude', { hook_event_name: 'PermissionRequest', session_id: 'claude-1' }).type, 'waiting');
  assert.equal(toTaskEvent('antigravity', { hookEventName: 'Stop', conversationId: 'agy-1', fullyIdle: false }).type, 'progress');
  assert.equal(toTaskEvent('antigravity', { hookEventName: 'Stop', conversationId: 'agy-1', terminationReason: 'ERROR' }).type, 'failed');
  assert.equal(toTaskEvent('antigravity', { hookEventName: 'Stop', conversationId: 'agy-1', fullyIdle: true }).type, 'completed');
  assert.ok(hookConfig('codex', 'test-command').hooks.UserPromptSubmit[0].hooks[0].command);
  assert.ok(hookConfig('claude', 'test-command').hooks.StopFailure);
  assert.ok(hookConfig('antigravity', 'test-command')['quota-task-tracking'].Stop[0].command);
});

test('Claude and Antigravity panel adapters pass the prompt over stdin and parse model answers', async () => {
  const claude = await askClaudeTask('Özetle.', { run: async (command, args, { input }) => {
    assert.equal(command, 'claude');
    assert.equal(input, 'Özetle.');
    assert.equal(args[args.indexOf('--tools') + 1], '');
    return JSON.stringify({ is_error: false, result: 'Özet hazır.', modelUsage: { 'claude-model': {} } });
  } });
  assert.deepEqual(claude, { text: 'Özet hazır.', model: 'claude-model' });

  await assert.rejects(askAntigravityTask('Özetle.', { env: {} }), /GEMINI_API_KEY/);
  const antigravity = await askAntigravityTask('Özetle.', {
    env: { GEMINI_API_KEY: 'test-only', ANTIGRAVITY_PYTHON: 'configured-python' },
    run: async (command, [script], { input }) => {
      assert.equal(command, 'configured-python');
      assert.match(script, /antigravity_task\.py$/);
      assert.equal(input, 'Özetle.');
      return JSON.stringify({ text: 'Özet hazır.', model: 'Gemini' });
    },
  });
  assert.deepEqual(antigravity, { text: 'Özet hazır.', model: 'Gemini' });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecastWindow } from '../src/forecast.js';
import { ProviderCache } from '../src/cache.js';
import { ReadingStore } from '../src/store.js';
import { createApp } from '../src/server.js';

const reading = (used) => ({
  plan: null,
  groups: [{ id: 'g', name: 'G', windows: [{ id: '5h', usedPercent: used, windowMinutes: 300, resetsAt: '2026-12-11T06:00:00.000Z', availability: 'ok' }] }],
});

test('forecast: one reading gives the average pace (example: 66% used, 1h to reset)', () => {
  const now = new Date('2026-12-11T05:00:00Z');
  const f = forecastWindow({ usedPercent: 66, windowMinutes: 300, resetsAt: '2026-12-11T06:00:00Z', availability: 'ok' }, [], now);
  assert.equal(f.elapsedHours, 4);
  assert.equal(f.averageRatePerHour, 16.5);
  assert.equal(f.basis, 'average');
  // 34% left at 16.5%/h lasts ~2h, longer than the 1h to reset.
  assert.equal(f.willExhaustBeforeReset, false);
  assert.equal(f.exhaustsAt, null);
});

test('forecast: a recent burst predicts exhaustion before reset', () => {
  const now = new Date('2026-12-11T05:00:00Z');
  const previous = [{ usedPercent: 40, fetchedAt: '2026-12-11T04:30:00Z' }];
  const f = forecastWindow({ usedPercent: 66, windowMinutes: 300, resetsAt: '2026-12-11T06:00:00Z', availability: 'ok' }, previous, now);
  assert.equal(f.basis, 'recent');
  assert.equal(f.recentRatePerHour, 52);
  assert.equal(f.willExhaustBeforeReset, true);
  assert.ok(Date.parse(f.exhaustsAt) < Date.parse('2026-12-11T06:00:00Z'));
});

test('forecast: a 1% step half an hour apart on a weekly window is not treated as the pace', () => {
  // Real case: Claude weekly 56% → 57% within 30 min; the recent rate would be 2%/h and predict exhaustion.
  const now = new Date('2026-12-11T05:00:00Z');
  const previous = [{ usedPercent: 56, fetchedAt: '2026-12-11T04:30:00Z' }];
  const f = forecastWindow({ usedPercent: 57, windowMinutes: 10080, resetsAt: '2026-12-12T06:00:00Z', availability: 'ok' }, previous, now);
  assert.equal(f.basis, 'average');
  assert.equal(f.willExhaustBeforeReset, false);
});

test('forecast: unavailable window has no forecast', () => {
  assert.equal(forecastWindow({ id: 'weekly', availability: 'not_in_plan' }), null);
});

test('forecast: a window whose last reset time has passed has no forecast', () => {
  const now = new Date('2026-12-11T06:05:00Z');
  assert.equal(forecastWindow(reading(66).groups[0].windows[0], [], now), null);
});

test('cache: refreshes only after its interval and shares one in-flight run', async () => {
  let t = Date.parse('2026-12-11T05:00:00Z');
  let calls = 0;
  const cache = new ProviderCache({
    now: () => new Date(t),
    providers: {
      p: {
        ttlMs: 5 * 60000,
        read: async () => {
          calls++;
          await new Promise((r) => setTimeout(r, 10));
          return reading(calls);
        },
      },
    },
  });
  await Promise.all([cache.get('p'), cache.get('p'), cache.get('p')]);
  assert.equal(calls, 1);
  t += 4 * 60000;
  await cache.get('p');
  assert.equal(calls, 1);
  t += 2 * 60000;
  const snap = await cache.get('p');
  assert.equal(calls, 2);
  assert.equal(snap.status, 'ok');
});

test('cache: failure keeps the last good reading and marks it stale', async () => {
  let t = Date.parse('2026-12-11T05:00:00Z');
  let fail = false;
  const cache = new ProviderCache({
    now: () => new Date(t),
    errorBackoffMs: 60000,
    providers: { p: { ttlMs: 60000, read: async () => { if (fail) { throw new Error('boom'); } return reading(10); } } },
  });
  await cache.get('p');
  fail = true;
  t += 60000;
  const snap = await cache.get('p');
  assert.equal(snap.status, 'stale');
  assert.equal(snap.error, 'boom');
  assert.equal(snap.lastSuccessAt, '2026-12-11T05:00:00.000Z');
  assert.equal(snap.groups[0].windows[0].usedPercent, 10);
});

test('cache: provider never succeeding is an error with no data', async () => {
  const cache = new ProviderCache({ providers: { p: { ttlMs: 60000, read: async () => { throw new Error('not logged in'); } } } });
  const snap = await cache.get('p');
  assert.equal(snap.status, 'error');
  assert.deepEqual(snap.groups, []);
});

test('store: records readings and finds earlier ones of the same window', () => {
  const store = new ReadingStore(':memory:');
  store.record('p', reading(10), '2026-12-11T04:00:00.000Z');
  store.record('p', reading(20), '2026-12-11T04:30:00.000Z');
  const prev = store.previous('p', 'g', '5h', '2026-12-11T06:00:00.000Z', '2026-12-11T05:00:00.000Z');
  assert.deepEqual(prev.map((r) => r.usedPercent), [10, 20]);
  assert.equal(store.history({ since: '2026-12-11T04:15:00.000Z' }).length, 1);
});

test('http: /api/usage returns providers with forecasts, CORS only for allowed origins', async () => {
  const store = new ReadingStore(':memory:');
  const cache = new ProviderCache({ store, providers: { p: { ttlMs: 60000, read: async () => reading(30) } } });
  const server = createApp({ cache, store, allowedOrigins: ['http://localhost:3000'] }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/api/usage`, { headers: { Origin: 'http://localhost:3000' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:3000');
    const body = await res.json();
    assert.equal(body.providers[0].provider, 'p');
    assert.ok('forecast' in body.providers[0].groups[0].windows[0]);

    const other = await fetch(`${base}/api/usage`, { headers: { Origin: 'http://evil.example' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);

    const bad = await fetch(`${base}/api/usage?provider=nope`);
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});

test('http: a query can change one provider’s refresh interval without changing the defaults', async () => {
  let time = Date.parse('2026-12-11T05:00:00Z');
  let claudeReads = 0;
  let codexReads = 0;
  const cache = new ProviderCache({
    now: () => new Date(time),
    providers: {
      claude: { ttlMs: 900000, read: async () => reading(++claudeReads) },
      codex: { ttlMs: 300000, read: async () => reading(++codexReads) },
    },
  });
  const server = createApp({ cache, allowedOrigins: [] }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/usage`;

  try {
    await (await fetch(url)).json();
    time += 2 * 60000;
    const overrides = await (await fetch(`${url}?provider=claude&refreshMinutes=2`)).json();
    assert.equal(overrides.providers[0].refreshIntervalSeconds, 120);
    assert.equal(claudeReads, 2);
    assert.equal(codexReads, 1);

    time += 2 * 60000;
    const defaults = await (await fetch(url)).json();
    assert.deepEqual(defaults.providers.map((provider) => provider.refreshIntervalSeconds), [900, 300]);
    assert.equal(claudeReads, 2);
    assert.equal(codexReads, 1);

    for (const query of ['provider=claude&refreshMinutes=0', 'provider=claude&refreshMinutes=2.5', 'refreshMinutes=5']) {
      const invalid = await fetch(`${url}?${query}`);
      assert.equal(invalid.status, 400);
      await invalid.text();
    }
  } finally {
    server.close();
  }
});

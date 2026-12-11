import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCodexRateLimits } from '../src/providers/codex.js';
import { parseAgyUsage } from '../src/providers/antigravity.js';
import { parseClaudeUsageScreen, parseResetLabel } from '../src/providers/claude.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('codex: primary/secondary become 5h and weekly windows', () => {
  const r = parseCodexRateLimits(JSON.parse(fixture('codex-rate-limits.json')).result);
  assert.equal(r.plan, 'plus');
  const [five, week] = r.groups[0].windows;
  assert.deepEqual(five, { id: '5h', usedPercent: 19, windowMinutes: 300, resetsAt: '2026-12-11T04:42:59.000Z', availability: 'ok' });
  assert.equal(week.id, 'weekly');
  assert.equal(week.usedPercent, 52);
});

test('codex: a missing window is reported as not in plan', () => {
  const r = parseCodexRateLimits({ rateLimits: { planType: 'free', primary: { usedPercent: 5, windowDurationMins: 300, resetsAt: 1 }, secondary: null } });
  assert.deepEqual(r.groups[0].windows[1], { id: 'weekly', availability: 'not_in_plan' });
});

test('codex: response without rateLimits throws', () => {
  assert.throws(() => parseCodexRateLimits({}), /no rateLimits/);
});

test('antigravity: groups and remaining fraction are converted', () => {
  const r = parseAgyUsage(JSON.parse(fixture('agy-usage.json')));
  assert.equal(r.groups.length, 1);
  const g = r.groups[0];
  assert.equal(g.id, 'gemini-models');
  assert.equal(g.name, 'Gemini Models');
  const weekly = g.windows.find((w) => w.id === 'weekly');
  assert.equal(weekly.usedPercent, 31.4);
  assert.equal(weekly.windowMinutes, 10080);
  assert.equal(g.windows.find((w) => w.id === '5h').usedPercent, 0);
});

test('antigravity: failed status throws', () => {
  assert.throws(() => parseAgyUsage({ status: 'ERROR' }), /did not succeed/);
});

test('claude: reset label without a date is the next occurrence', () => {
  const now = new Date('2026-12-11T05:00:00Z'); // 08:00 Istanbul
  assert.equal(parseResetLabel('9:20am', 'Europe/Istanbul', now), '2026-12-11T06:20:00.000Z');
  assert.equal(parseResetLabel('7am', 'Europe/Istanbul', now), '2026-12-12T04:00:00.000Z');
  assert.equal(parseResetLabel('1:05pm', 'Europe/Istanbul', now), '2026-12-11T10:05:00.000Z');
});

test('claude: dated reset label, including year rollover', () => {
  const now = new Date('2026-12-11T05:00:00Z');
  assert.equal(parseResetLabel('Dec 12, 9am', 'Europe/Istanbul', now), '2026-12-12T06:00:00.000Z');
  assert.equal(parseResetLabel('Jan 2, 9am', 'Europe/Istanbul', now), '2027-01-02T06:00:00.000Z');
  assert.equal(parseResetLabel('soon', 'Europe/Istanbul', now), null);
});

test('claude: real /usage screen text is parsed', () => {
  const now = new Date('2026-12-11T05:00:00Z');
  const r = parseClaudeUsageScreen(fixture('claude-usage-screen.txt'), now);
  const ids = r.groups[0].windows.map((w) => w.id);
  assert.deepEqual(ids, ['5h', 'weekly', 'weekly:fable']);
  const [five, week, fable] = r.groups[0].windows;
  assert.equal(five.usedPercent, 0);
  assert.equal(five.resetsAt, '2026-12-11T06:20:00.000Z');
  assert.equal(week.usedPercent, 56);
  assert.equal(week.resetsAt, '2026-12-12T06:00:00.000Z');
  assert.equal(fable.usedPercent, 2);
});

test('claude: screen without quota bars throws', () => {
  assert.throws(() => parseClaudeUsageScreen('Welcome to Claude Code'), /Could not find/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkCli } from '../src/cli-version.js';
import { parseCodexRateLimits } from '../src/providers/codex.js';
import { parseAgyUsage } from '../src/providers/antigravity.js';
import { parseClaudeUsageScreen, parseResetLabel, readClaude } from '../src/providers/claude.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('CLI check identifies a missing executable', async () => {
  const cause = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' });
  const run = async () => {
    throw new Error('Could not start', { cause });
  };
  await assert.rejects(checkCli('claude', { run }), /claude bulunamadı.*PATH/);
});

test('CLI check accepts the documented agy version and newer versions', async () => {
  const check = (version) => checkCli('agy', { minimum: '1.5.22', run: async () => version });
  assert.equal(await check('agy v1.5.22'), '1.5.22');
  assert.equal(await check('1.6.1'), '1.6.1');
  await assert.rejects(check('1.5.20'), /agy 1\.5\.20.*1\.5\.22/);
});

test('codex: primary/secondary become 5h and weekly windows', () => {
  const reading = parseCodexRateLimits(JSON.parse(fixture('codex-rate-limits.json')).result);
  assert.equal(reading.plan, 'plus');
  const [five, week] = reading.groups[0].windows;
  assert.deepEqual(five, {
    id: '5h',
    usedPercent: 19,
    windowMinutes: 300,
    resetsAt: '2026-12-11T04:42:59.000Z',
    availability: 'ok',
  });
  assert.equal(week.id, 'weekly');
  assert.equal(week.usedPercent, 52);
});

test('codex: a missing window is reported as not in plan', () => {
  const reading = parseCodexRateLimits({
    rateLimits: {
      planType: 'free',
      primary: { usedPercent: 5, windowDurationMins: 300, resetsAt: 1 },
      secondary: null,
    },
  });
  assert.deepEqual(reading.groups[0].windows[1], { id: 'weekly', availability: 'not_in_plan' });
});

test('codex: a weekly-only limit is recognized by its duration even in the primary slot', () => {
  const weekly = { usedPercent: 25, windowDurationMins: 10080, resetsAt: 1797271801 };
  const reading = parseCodexRateLimits({
    rateLimits: { planType: 'pro', primary: { usedPercent: 5, windowDurationMins: 300 } },
    rateLimitsByLimitId: { codex: { primary: weekly, secondary: null } },
  });
  assert.equal(reading.plan, 'pro');
  assert.deepEqual(reading.groups[0].windows, [
    { id: '5h', availability: 'not_in_plan' },
    { id: 'weekly', usedPercent: 25, windowMinutes: 10080, resetsAt: '2026-12-14T18:10:01.000Z', availability: 'ok' },
  ]);
});

test('codex: an unidentified limit is displayed as unavailable instead of a plan exclusion', () => {
  const reading = parseCodexRateLimits({ rateLimits: { primary: { usedPercent: 10 }, secondary: null } });
  assert.deepEqual(reading.groups[0].windows, [
    { id: '5h', availability: 'unknown' },
    { id: 'weekly', availability: 'unknown' },
  ]);
});

test('codex: response without rateLimits throws', () => {
  assert.throws(() => parseCodexRateLimits({}), /rateLimits yok/);
});

test('antigravity: groups and remaining fraction are converted', () => {
  const reading = parseAgyUsage(JSON.parse(fixture('agy-usage.json')));
  assert.equal(reading.groups.length, 1);
  const group = reading.groups[0];
  assert.equal(group.id, 'gemini-models');
  assert.equal(group.name, 'Gemini Models');
  const weekly = group.windows.find((window) => window.id === 'weekly');
  assert.equal(weekly.usedPercent, 31.4);
  assert.equal(weekly.windowMinutes, 10080);
  assert.equal(group.windows.find((window) => window.id === '5h').usedPercent, 0);
});

test('antigravity: failed status throws', () => {
  assert.throws(() => parseAgyUsage({ status: 'ERROR' }), /başarısız oldu/);
});

test('antigravity: groups keep their own windows and missing percentages are unknown', () => {
  const input = JSON.parse(fixture('agy-usage.json'));
  input.command.data.groups.push({
    name: 'Claude and GPT models',
    buckets: [
      { window: '5h', remaining_fraction: 0.2 },
      { window: 'weekly', remaining_fraction: null },
    ],
  });
  const { groups } = parseAgyUsage(input);
  assert.deepEqual(
    groups.map((group) => group.id),
    ['gemini-models', 'claude-and-gpt-models']
  );
  assert.equal(groups[1].windows[0].usedPercent, 80);
  assert.deepEqual(groups[1].windows[1], { id: 'weekly', availability: 'unknown' });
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
  const reading = parseClaudeUsageScreen(fixture('claude-usage-screen.txt'), now);
  const ids = reading.groups[0].windows.map((window) => window.id);
  assert.deepEqual(ids, ['5h', 'weekly', 'weekly:fable']);
  const [five, week, fable] = reading.groups[0].windows;
  assert.equal(five.usedPercent, 0);
  assert.equal(five.resetsAt, '2026-12-11T06:20:00.000Z');
  assert.equal(week.usedPercent, 56);
  assert.equal(week.resetsAt, '2026-12-12T06:00:00.000Z');
  assert.equal(fable.usedPercent, 2);
});

test('claude: screen without quota bars throws', () => {
  assert.throws(() => parseClaudeUsageScreen('Welcome to Claude Code'), /kota çubukları bulunamadı/);
});

test('claude: reads the plan from auth status and returns only quota and plan information', async () => {
  const run = async (command, args) => {
    if (command === 'claude') {
      assert.deepEqual(args, ['auth', 'status', '--json']);
      return JSON.stringify({
        loggedIn: true,
        subscriptionType: 'team',
        planTier: 'other',
        email: 'test@example.invalid',
      });
    }
    return fixture('claude-usage-screen.txt');
  };
  const reading = await readClaude({ run });
  assert.equal(reading.plan, 'team');
  assert.deepEqual(Object.keys(reading).sort(), ['groups', 'plan']);
});

test('claude: unavailable auth status does not discard a successful quota reading', async () => {
  const run = async (command) => {
    if (command === 'claude') {
      throw new Error('Unknown subcommand');
    }
    return fixture('claude-usage-screen.txt');
  };
  const reading = await readClaude({ run });
  assert.equal(reading.plan, null);
  assert.ok(reading.groups[0].windows.some((window) => window.id === 'weekly' && window.availability === 'ok'));
});

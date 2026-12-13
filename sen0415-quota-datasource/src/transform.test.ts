import { FieldType } from '@grafana/data';
import { groupMatches, historyToFrames, snapshotsToFrame } from './transform';
import { HistoryReading, ProviderSnapshot } from './types';

const agy: ProviderSnapshot = {
  provider: 'antigravity',
  status: 'ok',
  error: null,
  lastAttemptAt: '2026-12-11T05:00:00.000Z',
  lastSuccessAt: '2026-12-11T05:00:00.000Z',
  refreshIntervalSeconds: 600,
  plan: null,
  groups: [
    {
      id: 'gemini-models',
      name: 'Gemini Models',
      description: 'Models within this group: Gemini 4 Hydrogen',
      windows: [
        {
          id: 'weekly',
          usedPercent: 31.4,
          windowMinutes: 10080,
          resetsAt: '2026-12-13T00:51:46Z',
          availability: 'ok',
          forecast: {
            elapsedHours: 120,
            hoursToReset: 48,
            averageRatePerHour: 0.3,
            recentRatePerHour: null,
            basis: 'average',
            exhaustsAt: null,
            willExhaustBeforeReset: false,
          },
        },
      ],
    },
    { id: 'claude-gpt', name: 'Claude/GPT', windows: [{ id: '5h', availability: 'not_in_plan' }] },
  ],
};

const claudeDown: ProviderSnapshot = {
  provider: 'claude',
  status: 'error',
  error: 'Claude Code is not logged in',
  lastAttemptAt: '2026-12-11T05:00:00.000Z',
  lastSuccessAt: null,
  refreshIntervalSeconds: 900,
  plan: null,
  groups: [],
};

const field = (frame: ReturnType<typeof snapshotsToFrame>, name: string) => frame.fields.find((f) => f.name === name)!;

describe('groupMatches', () => {
  it('keeps everything for an empty or "all" filter', () => {
    expect(groupMatches({ id: 'a', name: 'A' }, '')).toBe(true);
    expect(groupMatches({ id: 'a', name: 'A' }, '$__all')).toBe(true);
  });
  it('matches by id or name, case-insensitively', () => {
    expect(groupMatches({ id: 'gemini-models', name: 'Gemini Models' }, 'GEMINI-MODELS')).toBe(true);
    expect(groupMatches({ id: 'gemini-models', name: 'Gemini Models' }, 'gemini models')).toBe(true);
    expect(groupMatches({ id: 'gemini-models', name: 'Gemini Models' }, 'claude-gpt')).toBe(false);
  });
});

describe('snapshotsToFrame', () => {
  it('makes one row per window with typed fields', () => {
    const frame = snapshotsToFrame('A', [agy]);
    expect(frame.length).toBe(2);
    expect(field(frame, 'usedPercent').values).toEqual([31.4, null]);
    expect(field(frame, 'usedPercent').config.unit).toBe('percent');
    expect(field(frame, 'resetsAt').type).toBe(FieldType.time);
    expect(field(frame, 'resetsAt').values[0]).toBe(Date.parse('2026-12-13T00:51:46Z'));
    expect(field(frame, 'availability').values).toEqual(['ok', 'not_in_plan']);
    expect(field(frame, 'groupDescription').values).toEqual(['Models within this group: Gemini 4 Hydrogen', null]);
    expect(field(frame, 'averageRatePerHour').values[0]).toBe(0.3);
  });

  it('filters groups', () => {
    const frame = snapshotsToFrame('A', [agy], 'claude-gpt');
    expect(field(frame, 'group').values).toEqual(['Claude/GPT']);
  });

  it('keeps a provider without data as a status row', () => {
    const frame = snapshotsToFrame('A', [claudeDown]);
    expect(frame.length).toBe(1);
    expect(field(frame, 'status').values).toEqual(['error']);
    expect(field(frame, 'error').values).toEqual(['Claude Code is not logged in']);
    expect(field(frame, 'window').values).toEqual([null]);
  });
});

describe('historyToFrames', () => {
  const reading = (fetchedAt: string, usedPercent: number, windowId = '5h'): HistoryReading => ({
    provider: 'codex',
    groupId: 'codex',
    windowId,
    usedPercent,
    windowMinutes: 300,
    resetsAt: null,
    fetchedAt,
  });

  it('splits readings into series and keeps the time range', () => {
    const from = Date.parse('2026-12-11T04:00:00Z');
    const to = Date.parse('2026-12-11T06:00:00Z');
    const frames = historyToFrames(
      'A',
      [
        reading('2026-12-11T03:00:00Z', 1),
        reading('2026-12-11T04:30:00Z', 10),
        reading('2026-12-11T05:00:00Z', 20),
        reading('2026-12-11T05:00:00Z', 50, 'weekly'),
      ],
      from,
      to
    );
    expect(frames).toHaveLength(2);
    const fiveHour = frames.find((f) => f.name === 'codex codex 5h')!;
    expect(fiveHour.fields[1].values).toEqual([10, 20]);
    expect(fiveHour.fields[1].labels).toEqual({ provider: 'codex', group: 'codex', window: '5h' });
  });

  it('shows a full unused quota and names series by provider, model group and window', () => {
    const first = '2026-12-11T04:00:00Z';
    const second = '2026-12-11T05:00:00Z';
    const last = '2026-12-11T06:00:00Z';
    const frames = historyToFrames(
      'A',
      [
        reading(first, 0),
        reading(second, 20),
        reading(last, 100),
        { ...reading(first, 30, 'weekly:fable'), provider: 'claude', groupId: 'claude' },
        { ...reading(first, 40, 'weekly'), provider: 'antigravity', groupId: 'gemini-models' },
        { ...reading(first, 50), provider: 'antigravity', groupId: 'claude-and-gpt-models' },
      ],
      Date.parse(first),
      Date.parse(last),
      undefined,
      'remaining'
    );

    const fields = frames.map((frame) => field(frame, 'remainingPercent'));
    expect(fields.map((f) => f.config.displayNameFromDS)).toEqual([
      'Claude · Haftalık (Fable)',
      'ChatGPT / Codex · 5 saatlik',
      'Antigravity · Claude/GPT · 5 saatlik',
      'Antigravity · Gemini · Haftalık',
    ]);
    expect(fields[1].values).toEqual([100, 80, 0]);
    expect(fields[1].labels).toEqual({ provider: 'codex', group: 'codex', window: '5h' });
  });
});

import { createDataFrame, FieldType } from '@grafana/data';
import {
  formatDuration,
  formatResetStatus,
  framesToProviders,
  visibleGroups,
  windowMessage,
  windowTitle,
} from './model';

const table = (rows: Array<Record<string, unknown>>) => {
  const names = [
    'provider',
    'group',
    'groupId',
    'groupDescription',
    'window',
    'label',
    'availability',
    'usedPercent',
    'resetsAt',
    'status',
    'error',
    'plan',
    'cliVersion',
    'lastSuccessAt',
    'refreshIntervalSeconds',
    'averageRatePerHour',
    'recentRatePerHour',
    'forecastBasis',
    'exhaustsAt',
    'willExhaustBeforeReset',
  ];
  return createDataFrame({
    name: 'quota',
    fields: names.map((name) => ({ name, type: FieldType.other, values: rows.map((values) => values[name] ?? null) })),
  });
};

const row = (values: Record<string, unknown>) => ({ status: 'ok', availability: 'ok', lastSuccessAt: 1000, ...values });

describe('framesToProviders', () => {
  it('builds one view per provider in a fixed order, with groups and sorted windows', () => {
    const views = framesToProviders([
      table([
        row({
          provider: 'antigravity',
          groupId: 'gemini-models',
          group: 'Gemini Models',
          groupDescription: 'Models within this group: Gemini 4 Hydrogen',
          window: 'weekly',
          usedPercent: 31.4,
          cliVersion: '1.5.29',
        }),
        row({
          provider: 'antigravity',
          groupId: 'gemini-models',
          group: 'Gemini Models',
          window: '5h',
          usedPercent: 0,
        }),
        row({
          provider: 'codex',
          groupId: 'codex',
          group: 'Codex',
          window: 'weekly',
          usedPercent: 52,
          plan: 'plus',
          willExhaustBeforeReset: true,
        }),
        row({
          provider: 'claude',
          groupId: 'claude',
          group: 'Claude',
          window: 'weekly:fable',
          label: 'Current week (Fable)',
          usedPercent: 2,
        }),
      ]),
    ]);
    expect(views.map((view) => view.provider)).toEqual(['claude', 'codex', 'antigravity']);
    const [claude, codex, antigravity] = views;
    expect(antigravity.groups[0].windows.map((quota) => quota.id)).toEqual(['5h', 'weekly']);
    expect(antigravity.groups[0].description).toBe('Models within this group: Gemini 4 Hydrogen');
    expect(antigravity.cliVersion).toBe('1.5.29');
    expect(codex.plan).toBe('plus');
    expect(codex.groups[0].windows[0].willExhaustBeforeReset).toBe(true);
    expect(claude.groups[0].windows[0].title).toBe('Haftalık · Fable');
  });

  it('keeps an erroring provider without groups and marks absent providers', () => {
    const views = framesToProviders([
      table([row({ provider: 'claude', status: 'error', error: 'not logged in', lastSuccessAt: null })]),
    ]);
    expect(views[0]).toMatchObject({ status: 'error', error: 'not logged in', groups: [] });
    expect(views[1].status).toBe('missing');
  });

  it('ignores frames that are not the quota table', () => {
    const other = createDataFrame({ fields: [{ name: 'Value', type: FieldType.number, values: [1] }] });
    expect(framesToProviders([other]).every((view) => view.status === 'missing')).toBe(true);
  });

  it('marks only the providers still waiting for a partial response as pending', () => {
    const partial = table([row({ provider: 'codex', groupId: 'codex', window: '5h', usedPercent: 0 })]);
    const providers = framesToProviders([partial], 'pending');
    expect(providers.map((provider) => provider.status)).toEqual(['pending', 'ok', 'pending']);
    expect(providers[1].groups[0].windows[0].usedPercent).toBe(0);
  });
});

describe('visibleGroups', () => {
  const gemini = { id: 'gemini-models', name: 'Gemini Models', windows: [] };
  const claude = { id: 'claude-gpt', name: 'Claude/GPT', windows: [] };
  const antigravity = { ...framesToProviders([])[2], groups: [gemini, claude] };

  it('uses the configured group on first render and respects an explicit empty selection', () => {
    expect(visibleGroups(antigravity, null, 'claude/gpt')).toEqual([claude]);
    expect(visibleGroups(antigravity, null, 'unknown')).toEqual([gemini]);
    expect(visibleGroups(antigravity, [], 'claude-gpt')).toEqual([]);
  });

  it('keeps selected groups in provider order, ignoring groups no longer available', () => {
    const selected = ['claude-gpt', 'removed', 'gemini-models'];
    expect(visibleGroups(antigravity, selected, '')).toEqual([gemini, claude]);
  });
});

describe('window helpers', () => {
  it('titles windows', () => {
    expect(windowTitle('5h')).toBe('5 saatlik');
    expect(windowTitle('weekly')).toBe('Haftalık');
    expect(windowTitle('weekly:fable')).toBe('Haftalık · fable');
  });

  it('distinguishes "not in plan" from "no data"', () => {
    const base = {
      id: '5h',
      title: '',
      resetsAt: null,
      averageRatePerHour: null,
      recentRatePerHour: null,
      forecastBasis: null,
      exhaustsAt: null,
      willExhaustBeforeReset: null,
    };
    expect(windowMessage({ ...base, availability: 'not_in_plan', usedPercent: null })).toBe('Bu planda yok');
    expect(windowMessage({ ...base, availability: 'unknown', usedPercent: null })).toBe('Veri alınamadı');
    expect(windowMessage({ ...base, availability: 'ok', usedPercent: 10 })).toBeNull();
  });

  it('formats durations', () => {
    expect(formatDuration(20 * 1000)).toBe('az önce');
    expect(formatDuration(45 * 60000)).toBe('45 dk');
    expect(formatDuration(135 * 60000)).toBe('2 sa 15 dk');
    expect(formatDuration((28 * 60 + 24) * 60000)).toBe('1 g 4 sa');
  });

  it('distinguishes upcoming and past reset times', () => {
    const now = 5000000;
    expect(formatResetStatus(now + 5 * 60000, now)).toBe('Sıfırlanmaya 5 dk');
    expect(formatResetStatus(now + 15000, now)).toBe('Sıfırlanmaya 1 dakikadan az');
    expect(formatResetStatus(now, now)).toBe('Sıfırlanma saati geçti');
    expect(formatResetStatus(now - 5 * 60000, now)).toBe('Sıfırlanma saati geçti');
  });
});

import { createDataFrame, DataFrame, FieldType } from '@grafana/data';
import { HistoryMetric, HistoryReading, PROVIDER_LABELS, PROVIDERS, ProviderSnapshot, QuotaGroup } from './types';

/** ISO date text → milliseconds, keeping a missing value as null. */
function time(iso?: string | null): number | null {
  if (!iso) {
    return null;
  }
  return Date.parse(iso);
}

const groupLabels: Record<string, string> = {
  'gemini-models': 'Gemini',
  'claude-and-gpt-models': 'Claude/GPT',
};

// Same wording as windowTitle() in sen0415-quota-panel/src/model.ts.
const windowLabels: Record<string, string> = {
  '5h': '5 saatlik',
  weekly: 'Haftalık',
};

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "5h" → "5 saatlik", "weekly" → "Haftalık", "120m" → "120 dk". */
function durationLabel(period: string): string {
  if (windowLabels[period]) {
    return windowLabels[period];
  }
  return period.replace(/^(\d+)m$/, '$1 dk');
}

/** Legend text, e.g. "Antigravity · Gemini · 5 saatlik" or "Claude · Haftalık (Fable)". */
function historySeriesLabel({ provider, groupId, windowId }: HistoryReading): string {
  const parts = [PROVIDER_LABELS[provider]];
  // Claude and Codex have a single group named after the provider; only show real groups.
  if (groupId !== provider) {
    parts.push(groupLabels[groupId] ?? groupId.replaceAll('-', ' '));
  }

  // "weekly:fable" → period "weekly", model "fable".
  const [period, model] = windowId.split(':', 2);
  if (model) {
    parts.push(`${durationLabel(period)} (${capitalize(model)})`);
  } else {
    parts.push(durationLabel(period));
  }
  return parts.filter(Boolean).join(' · ');
}

/** Provider order as on the cards, then group and window alphabetically. */
function compareSeries(a: HistoryReading, b: HistoryReading): number {
  const byProvider = PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider);
  if (byProvider !== 0) {
    return byProvider;
  }
  const byGroup = a.groupId.localeCompare(b.groupId);
  if (byGroup !== 0) {
    return byGroup;
  }
  return a.windowId.localeCompare(b.windowId);
}

/** True when `group` matches the filter (empty / "all" / "$__all" keep everything). */
export function groupMatches(group: Pick<QuotaGroup, 'id' | 'name'>, filter?: string): boolean {
  const selection = (filter ?? '').trim().toLowerCase();
  if (!selection || selection === 'all' || selection === '$__all') {
    return true;
  }
  return group.id.toLowerCase() === selection || group.name.toLowerCase() === selection;
}

function snapshotRows(snapshot: ProviderSnapshot, groupFilter?: string): Array<Record<string, unknown>> {
  const base = {
    provider: snapshot.provider,
    status: snapshot.status,
    error: snapshot.error,
    plan: snapshot.plan,
    cliVersion: snapshot.cliVersion,
    lastSuccessAt: time(snapshot.lastSuccessAt),
    refreshIntervalSeconds: snapshot.refreshIntervalSeconds,
  };
  const groups = snapshot.groups.filter((group) => groupMatches(group, groupFilter));
  if (groups.length === 0) {
    // The panel still needs the provider's status and error.
    return [{ ...base, availability: 'unknown' }];
  }

  return groups.flatMap((group) =>
    group.windows.map((window) => ({
      ...base,
      groupId: group.id,
      group: group.name,
      groupDescription: group.description,
      window: window.id,
      label: window.label,
      availability: window.availability,
      usedPercent: window.usedPercent,
      resetsAt: time(window.resetsAt),
      averageRatePerHour: window.forecast?.averageRatePerHour,
      recentRatePerHour: window.forecast?.recentRatePerHour,
      forecastBasis: window.forecast?.basis,
      exhaustsAt: time(window.forecast?.exhaustsAt),
      willExhaustBeforeReset: window.forecast?.willExhaustBeforeReset,
    }))
  );
}

/** Latest reading as one table, with a row per quota window. */
export function snapshotsToFrame(refId: string, snapshots: ProviderSnapshot[], groupFilter?: string): DataFrame {
  const rows = snapshots.flatMap((snapshot) => snapshotRows(snapshot, groupFilter));
  const col = (name: string, type: FieldType, unit?: string) => ({
    name,
    type,
    values: rows.map((row) => row[name] ?? null),
    config: unit ? { unit } : {},
  });

  return createDataFrame({
    refId,
    name: 'quota',
    fields: [
      col('provider', FieldType.string),
      col('group', FieldType.string),
      col('groupId', FieldType.string),
      col('groupDescription', FieldType.string),
      col('window', FieldType.string),
      col('label', FieldType.string),
      col('availability', FieldType.string),
      col('usedPercent', FieldType.number, 'percent'),
      col('resetsAt', FieldType.time),
      col('status', FieldType.string),
      col('error', FieldType.string),
      col('plan', FieldType.string),
      col('cliVersion', FieldType.string),
      col('lastSuccessAt', FieldType.time),
      col('refreshIntervalSeconds', FieldType.number, 's'),
      col('averageRatePerHour', FieldType.number),
      col('recentRatePerHour', FieldType.number),
      col('forecastBasis', FieldType.string),
      col('exhaustsAt', FieldType.time),
      col('willExhaustBeforeReset', FieldType.boolean),
    ],
  });
}

/** Stored readings as time series: one frame per provider / group / window, inside [from, to]. */
export function historyToFrames(
  refId: string,
  readings: HistoryReading[],
  from: number,
  to: number,
  groupFilter?: string,
  metric: HistoryMetric = 'used'
): DataFrame[] {
  const series = new Map<string, HistoryReading[]>();
  for (const reading of readings) {
    const timestamp = Date.parse(reading.fetchedAt);
    if (timestamp < from || timestamp > to) {
      continue;
    }
    const { provider, groupId, windowId } = reading;
    // Stored readings keep only the group id, so the history filter matches ids (e.g. gemini-models), not names.
    if (!groupMatches({ id: groupId, name: groupId }, groupFilter)) {
      continue;
    }
    const key = `${provider}|${groupId}|${windowId}`;
    const values = series.get(key) ?? [];
    values.push(reading);
    series.set(key, values);
  }

  // Every series has at least one sample, and all its samples share provider, group and window.
  const orderedSeries = [...series.values()].sort((a, b) => compareSeries(a[0], b[0]));
  const showRemaining = metric === 'remaining';
  return orderedSeries.map((samples) => {
    const { provider, groupId, windowId } = samples[0];
    return createDataFrame({
      refId,
      name: `${provider} ${groupId} ${windowId}`,
      fields: [
        { name: 'Time', type: FieldType.time, values: samples.map((sample) => Date.parse(sample.fetchedAt)) },
        {
          name: showRemaining ? 'remainingPercent' : 'usedPercent',
          type: FieldType.number,
          values: samples.map(({ usedPercent }) => (showRemaining ? 100 - usedPercent : usedPercent)),
          labels: { provider, group: groupId, window: windowId },
          config: { unit: 'percent', displayNameFromDS: historySeriesLabel(samples[0]) },
        },
      ],
    });
  });
}

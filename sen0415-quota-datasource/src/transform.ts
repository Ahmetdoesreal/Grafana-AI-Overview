import { createDataFrame, DataFrame, FieldType } from '@grafana/data';
import { HistoryMetric, HistoryReading, PROVIDER_LABELS, PROVIDERS, ProviderSnapshot, QuotaGroup } from './types';

const time = (iso?: string | null) => (iso ? Date.parse(iso) : null);
const groupLabels: Record<string, string> = {
  'gemini-models': 'Gemini',
  'claude-and-gpt-models': 'Claude/GPT',
};

function historySeriesLabel({ provider, groupId, windowId }: HistoryReading): string {
  const group = groupId === provider ? '' : groupLabels[groupId] ?? groupId.replaceAll('-', ' ');
  const [window, model] = windowId.split(':', 2);
  const duration = window === '5h' ? '5 saatlik' : window === 'weekly' ? 'Haftalık' : window.replace(/^(\d+)m$/, '$1 dk');
  const quota = model ? `${duration} (${model.charAt(0).toUpperCase()}${model.slice(1)})` : duration;
  return [PROVIDER_LABELS[provider], group, quota].filter(Boolean).join(' · ');
}

/** True when `group` matches the filter (empty / "all" / "$__all" keep everything). */
export function groupMatches(group: Pick<QuotaGroup, 'id' | 'name'>, filter?: string): boolean {
  const f = (filter ?? '').trim().toLowerCase();
  if (!f || f === 'all' || f === '$__all') {
    return true;
  }
  return group.id.toLowerCase() === f || group.name.toLowerCase() === f;
}

/**
 * Latest reading as one table: a row per quota window.
 * A provider without data still gets one row (window empty) so its status and error reach the panel.
 */
export function snapshotsToFrame(refId: string, snapshots: ProviderSnapshot[], groupFilter?: string): DataFrame {
  const rows: Array<Record<string, unknown>> = [];

  for (const s of snapshots) {
    const base = {
      provider: s.provider,
      status: s.status,
      error: s.error,
      plan: s.plan,
      cliVersion: s.cliVersion,
      lastSuccessAt: time(s.lastSuccessAt),
      refreshIntervalSeconds: s.refreshIntervalSeconds,
    };
    const groups = s.groups.filter((g) => groupMatches(g, groupFilter));
    if (groups.length === 0) {
      rows.push({ ...base, groupId: null, group: null, window: null, label: null, availability: 'unknown' });
      continue;
    }
    for (const g of groups) {
      for (const w of g.windows) {
        rows.push({
          ...base,
          groupId: g.id,
          group: g.name,
          groupDescription: g.description,
          window: w.id,
          label: w.label ?? null,
          availability: w.availability,
          usedPercent: w.usedPercent ?? null,
          resetsAt: time(w.resetsAt),
          averageRatePerHour: w.forecast?.averageRatePerHour ?? null,
          recentRatePerHour: w.forecast?.recentRatePerHour ?? null,
          forecastBasis: w.forecast?.basis ?? null,
          exhaustsAt: time(w.forecast?.exhaustsAt),
          willExhaustBeforeReset: w.forecast?.willExhaustBeforeReset ?? null,
        });
      }
    }
  }

  const col = (name: string, type: FieldType, unit?: string) => ({
    name,
    type,
    values: rows.map((r) => r[name] ?? null),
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
  for (const r of readings) {
    const t = Date.parse(r.fetchedAt);
    if (t < from || t > to || !groupMatches({ id: r.groupId, name: r.groupId }, groupFilter)) {
      continue;
    }
    const key = `${r.provider}|${r.groupId}|${r.windowId}`;
    const values = series.get(key);
    if (values) {
      values.push(r);
    } else {
      series.set(key, [r]);
    }
  }

  const orderedSeries = [...series.values()].sort(([a], [b]) =>
    PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider) ||
    a.groupId.localeCompare(b.groupId) ||
    a.windowId.localeCompare(b.windowId)
  );
  return orderedSeries.map((rs) => {
    const { provider, groupId, windowId } = rs[0];
    return createDataFrame({
      refId,
      name: `${provider} ${groupId} ${windowId}`,
      fields: [
        { name: 'Time', type: FieldType.time, values: rs.map((r) => Date.parse(r.fetchedAt)) },
        {
          name: metric === 'remaining' ? 'remainingPercent' : 'usedPercent',
          type: FieldType.number,
          values: rs.map((r) => metric === 'remaining' ? 100 - r.usedPercent : r.usedPercent),
          labels: { provider, group: groupId, window: windowId },
          config: { unit: 'percent', displayNameFromDS: historySeriesLabel(rs[0]) },
        },
      ],
    });
  });
}

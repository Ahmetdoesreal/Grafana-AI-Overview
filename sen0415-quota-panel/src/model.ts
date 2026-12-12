import { DataFrame } from '@grafana/data';

export type ProviderName = 'claude' | 'codex' | 'antigravity';
export type Availability = 'ok' | 'not_in_plan' | 'unknown';
export type ProviderStatus = 'ok' | 'stale' | 'error' | 'pending' | 'missing';

export interface WindowView {
  id: string;
  title: string;
  usedPercent: number | null;
  resetsAt: number | null;
  availability: Availability;
  averageRatePerHour: number | null;
  recentRatePerHour: number | null;
  forecastBasis: string | null;
  exhaustsAt: number | null;
  willExhaustBeforeReset: boolean | null;
}

export interface GroupView {
  id: string;
  name: string;
  description?: string | null;
  windows: WindowView[];
}

export interface ProviderView {
  provider: ProviderName;
  title: string;
  status: ProviderStatus;
  error: string | null;
  plan: string | null;
  cliVersion?: string | null;
  lastSuccessAt: number | null;
  refreshIntervalSeconds: number | null;
  groups: GroupView[];
}

export const PROVIDER_ORDER: ProviderName[] = ['claude', 'codex', 'antigravity'];
export const PROVIDER_TITLES: Record<ProviderName, string> = {
  claude: 'Claude',
  codex: 'ChatGPT / Codex',
  antigravity: 'Antigravity',
};

/** "5h" → "5 saatlik", "weekly" → "Haftalık", "weekly:fable" (label "Current week (Fable)") → "Haftalık · Fable". */
export function windowTitle(id: string, label?: string | null): string {
  if (id === '5h') {
    return '5 saatlik';
  }
  if (id === 'weekly') {
    return 'Haftalık';
  }
  if (id.startsWith('weekly:')) {
    const model = label?.match(/\(([^)]+)\)/)?.[1] ?? id.slice('weekly:'.length);
    return `Haftalık · ${model}`;
  }
  return id;
}

const windowOrder = (id: string) => (id === '5h' ? 0 : id === 'weekly' ? 1 : 2);

/**
 * Turn the data source's "quota" table (one row per window, see sen0415-quota-datasource) into one
 * view per provider. Providers missing from the data still get an entry so their card can say so.
 */
export function framesToProviders(frames: DataFrame[]): ProviderView[] {
  const byProvider = new Map<string, ProviderView>();

  for (const frame of frames) {
    const fields = new Map(frame.fields.map((f) => [f.name, f.values as unknown[]]));
    if (!fields.has('provider') || !fields.has('availability')) {
      continue;
    }
    const get = <T>(name: string, i: number): T | null => (fields.get(name)?.[i] ?? null) as T | null;

    for (let i = 0; i < frame.length; i++) {
      const provider = get<string>('provider', i) as ProviderName;
      if (!PROVIDER_ORDER.includes(provider)) {
        continue;
      }
      let view = byProvider.get(provider);
      if (!view) {
        view = {
          provider,
          title: PROVIDER_TITLES[provider],
          status: (get<string>('status', i) as ProviderStatus) ?? 'pending',
          error: get<string>('error', i),
          plan: get<string>('plan', i),
          cliVersion: get<string>('cliVersion', i),
          lastSuccessAt: get<number>('lastSuccessAt', i),
          refreshIntervalSeconds: get<number>('refreshIntervalSeconds', i),
          groups: [],
        };
        byProvider.set(provider, view);
      }

      const groupId = get<string>('groupId', i);
      const windowId = get<string>('window', i);
      if (!groupId || !windowId) {
        continue; // status-only row: the provider has no data
      }
      let group = view.groups.find((g) => g.id === groupId);
      if (!group) {
        group = {
          id: groupId,
          name: get<string>('group', i) ?? groupId,
          description: get<string>('groupDescription', i),
          windows: [],
        };
        view.groups.push(group);
      }
      group.windows.push({
        id: windowId,
        title: windowTitle(windowId, get<string>('label', i)),
        usedPercent: get<number>('usedPercent', i),
        resetsAt: get<number>('resetsAt', i),
        availability: (get<string>('availability', i) as Availability) ?? 'unknown',
        averageRatePerHour: get<number>('averageRatePerHour', i),
        recentRatePerHour: get<number>('recentRatePerHour', i),
        forecastBasis: get<string>('forecastBasis', i),
        exhaustsAt: get<number>('exhaustsAt', i),
        willExhaustBeforeReset: get<boolean>('willExhaustBeforeReset', i),
      });
    }
  }

  return PROVIDER_ORDER.map((provider) => {
    const view = byProvider.get(provider);
    if (!view) {
      return {
        provider,
        title: PROVIDER_TITLES[provider],
        status: 'missing' as const,
        error: null,
        plan: null,
        lastSuccessAt: null,
        refreshIntervalSeconds: null,
        groups: [],
      };
    }
    view.groups.forEach((g) => g.windows.sort((a, b) => windowOrder(a.id) - windowOrder(b.id)));
    return view;
  });
}

/** What a window shows instead of a bar when it has no value. */
export function windowMessage(w: WindowView): string | null {
  if (w.availability === 'not_in_plan') {
    return 'Bu planda yok';
  }
  if (w.availability !== 'ok' || w.usedPercent === null) {
    return 'Veri alınamadı';
  }
  return null;
}

/** "2 sa 15 dk", "3 g 4 sa", "45 dk", "az önce" for a duration in ms. */
export function formatDuration(ms: number): string {
  const totalMin = Math.round(Math.abs(ms) / 60000);
  if (totalMin < 1) {
    return 'az önce';
  }
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) {
    return h > 0 ? `${d} g ${h} sa` : `${d} g`;
  }
  if (h > 0) {
    return m > 0 ? `${h} sa ${m} dk` : `${h} sa`;
  }
  return `${m} dk`;
}

export function formatResetStatus(resetsAt: number, now: number): string {
  const remaining = resetsAt - now;
  if (remaining <= 0) {
    return 'Sıfırlanma saati geçti';
  }
  return remaining < 60000 ? 'Sıfırlanmaya 1 dakikadan az' : `Sıfırlanmaya ${formatDuration(remaining)}`;
}

/** Local date/time in Turkish, e.g. "12 Ara 09:00"; time only when it is today. */
export function formatClock(ms: number, now: number): string {
  const d = new Date(ms);
  const sameDay = new Date(now).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${time}`;
}

import { DataFrame } from '@grafana/data';

// The two plugins are built separately, so these provider lists are also kept in sen0415-quota-datasource/src/types.ts.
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

/** Same wording as windowLabels in sen0415-quota-datasource/src/transform.ts. "5h" → "5 saatlik", "weekly" → "Haftalık", "weekly:fable" (label "Current week (Fable)") → "Haftalık · Fable". */
export function windowTitle(id: string, label?: string | null): string {
  if (id === '5h') {
    return '5 saatlik';
  }
  if (id === 'weekly') {
    return 'Haftalık';
  }
  if (id.startsWith('weekly:')) {
    // Prefer the model name as the CLI wrote it ("Fable"), otherwise the end of the id ("fable").
    const labelMatch = label ? label.match(/\(([^)]+)\)/) : null;
    const model = labelMatch ? labelMatch[1] : id.slice('weekly:'.length);
    return `Haftalık · ${model}`;
  }
  return id;
}

function windowOrder(id: string): number {
  if (id === '5h') {
    return 0;
  }
  if (id === 'weekly') {
    return 1;
  }
  return 2;
}

type ReadCell = <T>(name: string) => T | null;

function readProvider(provider: ProviderName, read: ReadCell): ProviderView {
  return {
    provider,
    title: PROVIDER_TITLES[provider],
    status: read<ProviderStatus>('status') ?? 'pending',
    error: read('error'),
    plan: read('plan'),
    cliVersion: read('cliVersion'),
    lastSuccessAt: read('lastSuccessAt'),
    refreshIntervalSeconds: read('refreshIntervalSeconds'),
    groups: [],
  };
}

function appendWindow(provider: ProviderView, read: ReadCell) {
  const groupId = read<string>('groupId');
  const windowId = read<string>('window');
  if (!groupId || !windowId) {
    return; // A provider without a reading has only a status row.
  }

  let group = provider.groups.find((item) => item.id === groupId);
  if (!group) {
    group = {
      id: groupId,
      name: read<string>('group') ?? groupId,
      description: read('groupDescription'),
      windows: [],
    };
    provider.groups.push(group);
  }

  group.windows.push({
    id: windowId,
    title: windowTitle(windowId, read('label')),
    usedPercent: read('usedPercent'),
    resetsAt: read('resetsAt'),
    availability: read<Availability>('availability') ?? 'unknown',
    averageRatePerHour: read('averageRatePerHour'),
    recentRatePerHour: read('recentRatePerHour'),
    forecastBasis: read('forecastBasis'),
    exhaustsAt: read('exhaustsAt'),
    willExhaustBeforeReset: read('willExhaustBeforeReset'),
  });
}

/** Build the three cards in display order, including providers missing from the query. */
export function framesToProviders(
  frames: DataFrame[],
  missingStatus: 'missing' | 'pending' = 'missing'
): ProviderView[] {
  const byProvider = new Map<ProviderName, ProviderView>();

  for (const frame of frames) {
    const columns = new Map(frame.fields.map((field) => [field.name, field.values]));
    if (!columns.has('provider') || !columns.has('availability')) {
      continue;
    }

    for (let index = 0; index < frame.length; index++) {
      const read: ReadCell = (name) => columns.get(name)?.[index] ?? null;
      const provider = read<ProviderName>('provider');
      if (!provider || !PROVIDER_ORDER.includes(provider)) {
        continue;
      }

      let view = byProvider.get(provider);
      if (!view) {
        view = readProvider(provider, read);
        byProvider.set(provider, view);
      }
      appendWindow(view, read);
    }
  }

  return PROVIDER_ORDER.map((provider) => {
    const view = byProvider.get(provider);
    if (!view) {
      return {
        provider,
        title: PROVIDER_TITLES[provider],
        status: missingStatus,
        error: null,
        plan: null,
        lastSuccessAt: null,
        refreshIntervalSeconds: null,
        groups: [],
      };
    }
    for (const group of view.groups) {
      group.windows.sort((a, b) => windowOrder(a.id) - windowOrder(b.id));
    }
    return view;
  });
}

/**
 * The groups a card shows. `selectedIds` is null until the user picks something on the card.
 * Antigravity lets the user pick several groups; the other providers show one group at a time.
 */
export function visibleGroups(provider: ProviderView, selectedIds: string[] | null, defaultGroup: string): GroupView[] {
  const { groups } = provider;
  const multiple = provider.provider === 'antigravity';
  if (multiple && selectedIds !== null) {
    // The user's own selection. An empty list (they cleared it) shows no group.
    return groups.filter((group) => selectedIds.includes(group.id));
  }

  // One group: the user's pick, or for Antigravity the panel's default group, otherwise the first group.
  let wanted: string | undefined;
  if (multiple) {
    wanted = defaultGroup;
  } else if (selectedIds !== null) {
    wanted = selectedIds[0];
  }
  if (wanted) {
    const key = wanted.toLowerCase();
    const match = groups.find((group) => group.id === wanted || group.name.toLowerCase() === key);
    if (match) {
      return [match];
    }
  }
  return groups.slice(0, 1);
}

/** What a window shows instead of a bar when it has no value. */
export function windowMessage(quota: WindowView): string | null {
  if (quota.availability === 'not_in_plan') {
    return 'Bu planda yok';
  }
  if (quota.availability !== 'ok' || quota.usedPercent === null) {
    return 'Veri alınamadı';
  }
  return null;
}

/** "2 sa 15 dk", "3 g 4 sa", "45 dk", "az önce" for a duration in ms. */
export function formatDuration(ms: number): string {
  const totalMinutes = Math.round(Math.abs(ms) / 60000);
  if (totalMinutes < 1) {
    return 'az önce';
  }

  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `${days} g ${hours} sa` : `${days} g`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours} sa ${minutes} dk` : `${hours} sa`;
  }
  return `${minutes} dk`;
}

export function formatResetStatus(resetsAt: number, now: number): string {
  const remaining = resetsAt - now;
  if (remaining <= 0) {
    return 'Sıfırlanma saati geçti';
  }
  if (remaining < 60000) {
    return 'Sıfırlanmaya 1 dakikadan az';
  }
  return `Sıfırlanmaya ${formatDuration(remaining)}`;
}

/** Omit the date for today when a reference time is supplied. */
export function formatClock(ms: number, now?: number): string {
  const date = new Date(ms);
  const time = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (now !== undefined && new Date(now).toDateString() === date.toDateString()) {
    return time;
  }
  const day = date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
  return `${day} ${time}`;
}

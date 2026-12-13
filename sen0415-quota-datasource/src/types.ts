import { DataSourceJsonData } from '@grafana/data';
import { DataQuery } from '@grafana/schema';

// The two plugins are built separately, so these provider lists are also kept in sen0415-quota-panel/src/model.ts.
export type ProviderName = 'claude' | 'codex' | 'antigravity';
export const PROVIDERS: ProviderName[] = ['claude', 'codex', 'antigravity'];
export const PROVIDER_LABELS: Record<ProviderName, string> = {
  claude: 'Claude',
  codex: 'ChatGPT / Codex',
  antigravity: 'Antigravity',
};

export type QueryKind = 'current' | 'history';
export type HistoryMetric = 'used' | 'remaining';

export interface QuotaQuery extends DataQuery {
  /** current: latest reading of every window (table). history: stored readings as time series. */
  kind: QueryKind;
  /** 'all' or one provider. */
  provider: ProviderName | 'all';
  /** Group id or name to keep (e.g. an Antigravity model group); empty keeps all. Supports dashboard variables. */
  group?: string;
  historyMetric?: HistoryMetric;
  /** Per-provider overrides for this query, in whole minutes. */
  refreshMinutes?: Partial<Record<ProviderName, number>>;
}

export const DEFAULT_QUERY: Partial<QuotaQuery> = {
  kind: 'current',
  provider: 'all',
  group: '',
};

/** Also in sen0415-quota-panel/src/components/QuotaPanel.tsx and provisioning/datasources/datasources.yml. */
export const DEFAULT_SERVICE_URL = 'http://127.0.0.1:8787';

export interface QuotaDataSourceOptions extends DataSourceJsonData {
  /** Address of the local quota-service; the browser calls it directly. */
  serviceUrl?: string;
  ollama?: { url?: string; model?: string };
}

// ---- quota-service API (see quota-service/README.md) ----

export type Availability = 'ok' | 'not_in_plan' | 'unknown';

export interface Forecast {
  elapsedHours: number | null;
  hoursToReset: number | null;
  averageRatePerHour: number | null;
  recentRatePerHour: number | null;
  basis: 'recent' | 'average' | 'none';
  exhaustsAt: string | null;
  willExhaustBeforeReset: boolean;
}

export interface QuotaWindow {
  id: string;
  label?: string;
  usedPercent?: number;
  windowMinutes?: number | null;
  resetsAt?: string | null;
  availability: Availability;
  forecast?: Forecast | null;
}

export interface QuotaGroup {
  id: string;
  name: string;
  description?: string | null;
  windows: QuotaWindow[];
}

export interface ProviderSnapshot {
  provider: ProviderName;
  status: 'ok' | 'stale' | 'error' | 'pending';
  error: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  refreshIntervalSeconds: number;
  plan: string | null;
  cliVersion?: string | null;
  groups: QuotaGroup[];
}

export interface UsageResponse {
  generatedAt: string;
  providers: ProviderSnapshot[];
}

export interface HistoryReading {
  provider: ProviderName;
  groupId: string;
  windowId: string;
  usedPercent: number;
  windowMinutes: number | null;
  resetsAt: string | null;
  fetchedAt: string;
}

export interface HistoryResponse {
  since: string;
  readings: HistoryReading[];
}

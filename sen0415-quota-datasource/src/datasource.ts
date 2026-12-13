import {
  CoreApp,
  DataFrame,
  DataQueryError,
  DataQueryRequest,
  DataQueryResponse,
  DataSourceApi,
  DataSourceInstanceSettings,
  LoadingState,
  MetricFindValue,
  TestDataSourceResponse,
  TimeRange,
} from '@grafana/data';
import { getTemplateSrv } from '@grafana/runtime';
import { Observable } from 'rxjs';

import { historyToFrames, snapshotsToFrame } from './transform';
import {
  DEFAULT_QUERY,
  DEFAULT_SERVICE_URL,
  HistoryResponse,
  ProviderSnapshot,
  PROVIDERS,
  QuotaDataSourceOptions,
  QuotaQuery,
  UsageResponse,
} from './types';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reads the local quota-service straight from the browser.
 * Grafana's data proxy would run inside the Grafana server (a Docker container here), which cannot
 * reach a service bound to the host's loopback; the service allows the Grafana origin via CORS instead.
 */
export class DataSource extends DataSourceApi<QuotaQuery, QuotaDataSourceOptions> {
  serviceUrl: string;

  constructor(instanceSettings: DataSourceInstanceSettings<QuotaDataSourceOptions>) {
    super(instanceSettings);
    this.serviceUrl = (instanceSettings.jsonData.serviceUrl || DEFAULT_SERVICE_URL).replace(/\/+$/, '');
  }

  getDefaultQuery(_: CoreApp): Partial<QuotaQuery> {
    return DEFAULT_QUERY;
  }

  async getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.serviceUrl}${path}`, { signal });
    } catch {
      throw new Error(
        `Kota servisine ulaşılamadı (${this.serviceUrl}). Servisi repo kökünde "./start.sh" ile başlatın.`
      );
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`Kota servisi hata döndürdü (${response.status}): ${body.error ?? response.statusText}`);
    }
    return body as T;
  }

  private async readHistory(query: QuotaQuery, range: TimeRange, signal: AbortSignal): Promise<DataFrame[]> {
    const from = range.from.valueOf();
    const to = range.to.valueOf();
    const hours = Math.max(1, Math.ceil((Date.now() - from) / 3_600_000));
    const params = new URLSearchParams({ hours: String(hours) });
    if (query.provider && query.provider !== 'all') {
      params.set('provider', query.provider);
    }

    const { readings } = await this.getJson<HistoryResponse>(`/api/history?${params}`, signal);
    return historyToFrames(query.refId, readings, from, to, query.group, query.historyMetric);
  }

  private readTarget(query: QuotaQuery, range: TimeRange, signal: AbortSignal): Array<Promise<DataFrame[]>> {
    if (query.kind === 'history') {
      return [this.readHistory(query, range, signal)];
    }

    const providers = query.provider && query.provider !== 'all' ? [query.provider] : PROVIDERS;
    // One request per provider, so a slow CLI does not hold back the other cards. Each response stores its
    // snapshot by index and returns a table of every snapshot received so far; query() keeps the latest
    // table per target. Indexing (not push) keeps the provider order stable when a later request finishes first.
    const snapshots: ProviderSnapshot[][] = [];
    return providers.map(async (provider, index) => {
      const params = new URLSearchParams({ provider });
      const minutes = query.refreshMinutes?.[provider];
      if (minutes !== undefined) {
        params.set('refreshMinutes', String(minutes));
      }

      const body = await this.getJson<UsageResponse>(`/api/usage?${params}`, signal);
      snapshots[index] = body.providers;
      return [snapshotsToFrame(query.refId, snapshots.flat(), query.group)];
    });
  }

  query({ targets, range, scopedVars }: DataQueryRequest<QuotaQuery>): Observable<DataQueryResponse> {
    const templateSrv = getTemplateSrv();

    return new Observable((subscriber) => {
      const controller = new AbortController();
      const queries = targets
        .filter((target) => !target.hide)
        .map((target) => ({
          ...DEFAULT_QUERY,
          ...target,
          group: templateSrv.replace(target.group ?? '', scopedVars),
        }));
      const requests = queries.map((query) => this.readTarget(query, range, controller.signal));
      const framesByTarget: DataFrame[][] = [];
      const errors: DataQueryError[] = [];
      // A history query is one request; a current-quota query is one request per provider.
      let pending = requests.flat().length;

      const publish = () => {
        subscriber.next({
          key: 'quota',
          data: framesByTarget.flat(),
          errors: [...errors],
          state: pending > 0 ? LoadingState.Streaming : LoadingState.Done,
        });
        if (pending === 0) {
          subscriber.complete();
        }
      };

      const handleResponse = async (request: Promise<DataFrame[]>, index: number) => {
        try {
          framesByTarget[index] = await request;
        } catch (error) {
          errors.push({ refId: queries[index].refId, message: errorMessage(error) });
        }

        pending--;
        if (!subscriber.closed) {
          publish();
        }
      };

      if (pending === 0) {
        publish();
      }
      for (const [index, batch] of requests.entries()) {
        for (const request of batch) {
          void handleResponse(request, index);
        }
      }

      return () => controller.abort();
    });
  }

  /**
   * Dashboard variable support. Queries:
   *   providers            → claude, codex, antigravity
   *   groups(<provider>)   → that provider's quota groups, e.g. groups(antigravity)
   */
  async metricFindQuery(query: string): Promise<MetricFindValue[]> {
    const expression = getTemplateSrv()
      .replace(query ?? '')
      .trim();
    if (!expression || expression === 'providers') {
      return PROVIDERS.map((provider) => ({ text: provider, value: provider }));
    }
    // "groups(antigravity)" → "antigravity"
    const groupsQuery = expression.match(/^groups\((\w+)\)$/);
    if (!groupsQuery) {
      throw new Error('Desteklenen değişken sorguları: providers, groups(<provider>)');
    }
    const provider = groupsQuery[1];
    const body = await this.getJson<UsageResponse>(`/api/usage?provider=${provider}`);
    return body.providers.flatMap(({ groups }) => groups.map((group) => ({ text: group.name, value: group.id })));
  }

  async testDatasource(): Promise<TestDataSourceResponse> {
    try {
      const body = await this.getJson<{ status: string; providers: string[] }>('/api/health');
      return { status: 'success', message: `Kota servisi çalışıyor. Sağlayıcılar: ${body.providers.join(', ')}` };
    } catch (err) {
      return { status: 'error', message: errorMessage(err) };
    }
  }
}

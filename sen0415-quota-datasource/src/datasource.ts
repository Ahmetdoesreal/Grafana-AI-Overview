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
    let res: Response;
    try {
      res = await fetch(`${this.serviceUrl}${path}`, { signal });
    } catch {
      throw new Error(`Kota servisine ulaşılamadı (${this.serviceUrl}). Servisi "cd quota-service && npm start" ile başlatın.`);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Kota servisi hata döndürdü (${res.status}): ${body.error ?? res.statusText}`);
    }
    return body as T;
  }

  query(options: DataQueryRequest<QuotaQuery>): Observable<DataQueryResponse> {
    const templateSrv = getTemplateSrv();
    const targets = options.targets.filter((t) => !t.hide);
    const from = options.range.from.valueOf();
    const to = options.range.to.valueOf();

    return new Observable((subscriber) => {
      const controller = new AbortController();
      const { signal } = controller;
      const batches = targets.map((target) => {
        const q = { ...DEFAULT_QUERY, ...target } as QuotaQuery;
        const group = templateSrv.replace(q.group ?? '', options.scopedVars);
        const provider = q.provider === 'all' ? undefined : q.provider;

        if (q.kind === 'history') {
          const hours = Math.max(1, Math.ceil((Date.now() - from) / 3600000));
          const filter = provider ? `&provider=${provider}` : '';
          let frames: DataFrame[] = [];
          const read = async () => {
            const body = await this.getJson<HistoryResponse>(`/api/history?hours=${hours}${filter}`, signal);
            frames = historyToFrames(target.refId, body.readings, from, to, group, q.historyMetric);
          };
          return { refId: target.refId, reads: [read], data: () => frames };
        }

        const providers = provider ? [provider] : PROVIDERS;
        const snapshots: ProviderSnapshot[][] = [];
        const reads = providers.map((name, index) => async () => {
          const params = new URLSearchParams({ provider: name });
          const refresh = q.refreshMinutes?.[name];
          if (refresh !== undefined) {
            params.set('refreshMinutes', String(refresh));
          }
          const body = await this.getJson<UsageResponse>(`/api/usage?${params}`, signal);
          snapshots[index] = body.providers;
        });
        const data = () => snapshots.length ? [snapshotsToFrame(target.refId, snapshots.flat(), group)] : [];
        return { refId: target.refId, reads, data };
      });
      const errors: DataQueryError[] = [];
      let pending = batches.reduce((count, batch) => count + batch.reads.length, 0);

      const publish = () => {
        subscriber.next({
          key: 'quota',
          data: batches.flatMap((batch) => batch.data()),
          errors: [...errors],
          state: pending ? LoadingState.Streaming : LoadingState.Done,
        });
        if (!pending) {
          subscriber.complete();
        }
      };

      if (!pending) {
        publish();
      }

      batches.forEach(({ refId, reads }) => {
        reads.forEach((read) => {
          void read()
            .catch((error) => {
              errors.push({ refId, message: error instanceof Error ? error.message : String(error) });
            })
            .finally(() => {
              pending--;
              if (!subscriber.closed) {
                publish();
              }
            });
        });
      });

      return () => controller.abort();
    });
  }

  /**
   * Dashboard variable support. Queries:
   *   providers            → claude, codex, antigravity
   *   groups(<provider>)   → that provider's quota groups, e.g. groups(antigravity)
   */
  async metricFindQuery(query: string): Promise<MetricFindValue[]> {
    const q = getTemplateSrv().replace(query ?? '').trim();
    if (!q || q === 'providers') {
      return PROVIDERS.map((p) => ({ text: p, value: p }));
    }
    const m = q.match(/^groups\((\w+)\)$/);
    if (!m) {
      throw new Error('Desteklenen değişken sorguları: providers, groups(<provider>)');
    }
    const body = await this.getJson<UsageResponse>(`/api/usage?provider=${m[1]}`);
    return body.providers.flatMap((p) => p.groups.map((g) => ({ text: g.name, value: g.id })));
  }

  async testDatasource(): Promise<TestDataSourceResponse> {
    try {
      const body = await this.getJson<{ status: string; providers: string[] }>('/api/health');
      return { status: 'success', message: `Kota servisi çalışıyor. Sağlayıcılar: ${body.providers.join(', ')}` };
    } catch (err) {
      return { status: 'error', message: err instanceof Error ? err.message : String(err) };
    }
  }
}

import {
  DataFrame,
  DataQueryRequest,
  DataQueryResponse,
  DataSourceInstanceSettings,
  LoadingState,
} from '@grafana/data';
import { DataSource } from './datasource';
import { ProviderName, QuotaDataSourceOptions, QuotaQuery, UsageResponse } from './types';

jest.mock('@grafana/runtime', () => ({
  getTemplateSrv: () => ({ replace: (value: string) => value }),
}));

function usage(provider: ProviderName): UsageResponse {
  return {
    generatedAt: '2026-12-11T12:00:00Z',
    providers: [
      {
        provider,
        status: 'ok',
        error: null,
        lastAttemptAt: null,
        lastSuccessAt: null,
        refreshIntervalSeconds: 300,
        plan: null,
        groups: [],
      },
    ],
  };
}

function providerNames(result: DataQueryResponse) {
  const frame: DataFrame = result.data[0];
  return frame.fields.find((field) => field.name === 'provider')?.values;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

test('publishes ready providers together while a slow provider is still reading', async () => {
  const source = new DataSource({ jsonData: {} } as DataSourceInstanceSettings<QuotaDataSourceOptions>);
  const claude = deferred<UsageResponse>();
  const ready = deferred<DataQueryResponse>();
  const done = deferred<DataQueryResponse>();
  const getJson = jest.spyOn(source, 'getJson').mockImplementation((path) => {
    const name = new URL(path, source.serviceUrl).searchParams.get('provider') as ProviderName;
    return name === 'claude' ? claude.promise : Promise.resolve(usage(name));
  });
  const request = {
    targets: [{ refId: 'A', kind: 'current', provider: 'all', refreshMinutes: { codex: 9 } }],
    range: { from: new Date(), to: new Date() },
  } as unknown as DataQueryRequest<QuotaQuery>;

  const subscription = source.query(request).subscribe({
    next: (result) => {
      if (result.state === LoadingState.Done) {
        done.resolve(result);
      } else if (result.data[0]?.length === 2) {
        ready.resolve(result);
      }
    },
  });

  try {
    const partial = await ready.promise;
    expect(partial.state).toBe(LoadingState.Streaming);
    expect(providerNames(partial)).toEqual(['codex', 'antigravity']);
    expect(getJson).toHaveBeenCalledTimes(3);
    expect(getJson).toHaveBeenCalledWith('/api/usage?provider=claude', expect.any(AbortSignal));
    expect(getJson).toHaveBeenCalledWith('/api/usage?provider=codex&refreshMinutes=9', expect.any(AbortSignal));
    expect(getJson).toHaveBeenCalledWith('/api/usage?provider=antigravity', expect.any(AbortSignal));

    claude.resolve(usage('claude'));
    const final = await done.promise;
    expect(final.data).toHaveLength(1);
    expect(providerNames(final)).toEqual(['claude', 'codex', 'antigravity']);
  } finally {
    subscription.unsubscribe();
  }
});

import React, { useEffect, useMemo, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, LoadingState, PanelProps } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { getDataSourceSrv } from '@grafana/runtime';
import { QuotaOptions } from '../types';
import { framesToProviders } from '../model';
import { ProviderCard } from './ProviderCard';
import { DeveloperCredit } from './DeveloperCredit';
import { AiAdvice } from './AiAdvice';

const DEFAULT_SERVICE_URL = 'http://127.0.0.1:8787';

interface Props extends PanelProps<QuotaOptions> {}

const getStyles = (theme: GrafanaTheme2) => ({
  root: css`
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: auto;
    gap: ${theme.spacing(1.5)};
  `,
  grid: css`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
    gap: ${theme.spacing(1.5)};
    flex: 1;
    align-content: start;
    align-items: start;
  `,
  empty: css`
    color: ${theme.colors.text.secondary};
    padding: ${theme.spacing(2)};
  `,
});

/** Three quota cards (Claude, ChatGPT/Codex, Antigravity) from the quota data source's table. */
export const QuotaPanel: React.FC<Props> = ({ data, options, width, height }) => {
  const styles = useStyles2(getStyles);
  const providers = useMemo(() => framesToProviders(data.series), [data.series]);
  const hasQuotaTable = data.series.some((f) => f.fields.some((x) => x.name === 'availability'));
  const refreshing = data.state === LoadingState.Loading || data.state === LoadingState.Streaming;

  // Ask the same quota-service the panel's data source reads, so the address is configured once.
  const serviceUrl = useMemo(() => {
    const ref = data.request?.targets?.[0]?.datasource;
    const settings = ref ? getDataSourceSrv().getInstanceSettings(ref) : undefined;
    return (settings?.jsonData as { serviceUrl?: string } | undefined)?.serviceUrl || DEFAULT_SERVICE_URL;
  }, [data.request]);

  // Re-render every 30 s so countdowns move; this never triggers a query.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className={styles.root} style={{ width, height }}>
      {hasQuotaTable ? (
        <>
          <div className={styles.grid}>
            {providers.map((p) => (
              <ProviderCard
                key={p.provider}
                provider={refreshing && p.status === 'missing' ? { ...p, status: 'pending' } : p}
                options={options}
                now={now}
              />
            ))}
          </div>
          {options.showAiAdvice && (
            <AiAdvice providers={providers} backend={options.aiBackend ?? 'codex'} serviceUrl={serviceUrl} now={now} />
          )}
        </>
      ) : (
        <div className={styles.empty} data-testid="quota-panel-no-data">
          Kota verisi yok. Panelin veri kaynağı olarak <b>AI Kota Servisi</b> seçin ve sorgu türünü <b>Güncel kota</b> yapın.
        </div>
      )}
      <DeveloperCredit />
    </div>
  );
};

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
import type { OllamaConnection } from '../ai';

// Same default as DEFAULT_SERVICE_URL in sen0415-quota-datasource/src/types.ts.
const DEFAULT_SERVICE_URL = 'http://127.0.0.1:8787';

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
export const QuotaPanel: React.FC<PanelProps<QuotaOptions>> = ({ data, options, width, height }) => {
  const styles = useStyles2(getStyles);
  const hasQuotaTable = data.series.some((frame) => frame.fields.some((field) => field.name === 'availability'));
  const loading = data.state === LoadingState.Loading || data.state === LoadingState.Streaming;
  const providers = useMemo(
    () => framesToProviders(data.series, loading ? 'pending' : 'missing'),
    [data.series, loading]
  );

  // Ask the same quota-service the panel's data source reads, so the address is configured once.
  const datasource = data.request?.targets?.[0]?.datasource;
  const settings = datasource ? getDataSourceSrv().getInstanceSettings(datasource) : undefined;
  const connection = settings?.jsonData as { serviceUrl?: string; ollama?: OllamaConnection } | undefined;
  const serviceUrl = connection?.serviceUrl || DEFAULT_SERVICE_URL;

  // Re-render every 30 s so countdowns move; this never triggers a query.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className={styles.root} style={{ width, height }}>
      {hasQuotaTable ? (
        <div className={styles.grid}>
          {providers.map((provider) => (
            <ProviderCard key={provider.provider} provider={provider} options={options} now={now} />
          ))}
        </div>
      ) : (
        <div className={styles.empty} data-testid="quota-panel-no-data">
          Kota verisi yok. Panelin veri kaynağı olarak <b>AI Kota Servisi</b> seçin ve sorgu türünü <b>Güncel kota</b>{' '}
          yapın.
        </div>
      )}
      {hasQuotaTable && options.showAiAdvice && (
        <AiAdvice
          providers={providers}
          backend={options.aiBackend ?? 'codex'}
          serviceUrl={serviceUrl}
          ollama={connection?.ollama}
          now={now}
        />
      )}
      <DeveloperCredit />
    </div>
  );
};

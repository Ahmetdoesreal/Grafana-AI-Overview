import React, { useEffect, useMemo, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, PanelProps } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { QuotaOptions } from '../types';
import { framesToProviders } from '../model';
import { ProviderCard } from './ProviderCard';
import { DeveloperCredit } from './DeveloperCredit';

interface Props extends PanelProps<QuotaOptions> {}

const getStyles = (theme: GrafanaTheme2) => ({
  root: css`
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: auto;
  `,
  grid: css`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: ${theme.spacing(1.5)};
    flex: 1;
    align-content: start;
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
          {providers.map((p) => (
            <ProviderCard key={p.provider} provider={p} options={options} now={now} />
          ))}
        </div>
      ) : (
        <div className={styles.empty} data-testid="quota-panel-no-data">
          Kota verisi yok. Panelin veri kaynağı olarak <b>AI Kota Servisi</b> seçin ve sorgu türünü <b>Güncel kota</b> yapın.
        </div>
      )}
      <DeveloperCredit />
    </div>
  );
};

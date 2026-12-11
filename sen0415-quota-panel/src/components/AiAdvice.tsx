import React, { useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Button, useStyles2 } from '@grafana/ui';
import { AdviceResult, AI_BACKEND_LABELS, AiBackend, buildAdvicePrompt, requestAdvice } from '../ai';
import { formatClock, ProviderView } from '../model';

interface Props {
  providers: ProviderView[];
  backend: AiBackend;
  serviceUrl: string;
  now: number;
}

const getStyles = (theme: GrafanaTheme2) => ({
  box: css`
    border: 1px dashed ${theme.colors.border.medium};
    border-radius: ${theme.shape.radius.default};
    padding: ${theme.spacing(1, 1.5)};
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(0.75)};
  `,
  row: css`
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1)};
    flex-wrap: wrap;
  `,
  hint: css`
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.secondary};
  `,
  answer: css`
    white-space: pre-wrap;
    line-height: 1.5;
  `,
  error: css`
    color: ${theme.colors.error.text};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
});

/**
 * "Yorumla": the panel turns its quota data into a question and asks an AI model what to do.
 * With the Codex backend, the advice itself spends a little of the Codex quota shown above.
 */
export const AiAdvice: React.FC<Props> = ({ providers, backend, serviceUrl, now }) => {
  const styles = useStyles2(getStyles);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AdviceResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasData = providers.some((p) => p.groups.length > 0);

  const ask = async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(await requestAdvice(serviceUrl, buildAdvicePrompt(providers, Date.now()), backend));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const label = AI_BACKEND_LABELS[backend];

  return (
    <div className={styles.box} data-testid="ai-advice">
      <div className={styles.row}>
        <Button size="sm" icon={loading ? 'spinner' : 'ai'} onClick={ask} disabled={loading || !hasData} variant="secondary">
          {loading ? `${label} düşünüyor…` : `Yorumla (${label}'e sor)`}
        </Button>
        <span className={styles.hint}>
          {backend === 'codex'
            ? 'Not: Bu yorum, yukarıda izlediğin Codex kotasından biraz yer.'
            : 'Yerel model: kota harcamaz.'}
        </span>
      </div>
      {error && <div className={styles.error}>Yorum alınamadı: {error}</div>}
      {result && (
        <>
          <div className={styles.answer} data-testid="ai-advice-answer">
            {result.text}
          </div>
          <div className={styles.hint}>
            {AI_BACKEND_LABELS[result.backend as AiBackend] ?? result.backend}
            {result.model && result.model !== result.backend ? ` · ${result.model}` : ''} ·{' '}
            {formatClock(Date.parse(result.createdAt), now)}
            {result.cached ? ' · önbellekten' : ` · ${(result.durationMs / 1000).toFixed(1)} sn`}
          </div>
        </>
      )}
    </div>
  );
};

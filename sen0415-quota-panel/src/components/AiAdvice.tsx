import React, { useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Button, useStyles2 } from '@grafana/ui';
import { AdviceResult, AI_BACKEND_LABELS, AiBackend, buildAdvicePrompt, OllamaConnection, requestAdvice } from '../ai';
import { formatClock, ProviderView } from '../model';

interface Props {
  providers: ProviderView[];
  backend: AiBackend;
  serviceUrl: string;
  ollama?: OllamaConnection;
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

function adviceDetails(result: AdviceResult, now: number): string {
  const { backend, model, createdAt, cached, durationMs } = result;
  const parts = [AI_BACKEND_LABELS[backend as AiBackend] ?? backend];
  if (model && model !== backend) {
    parts.push(model);
  }
  parts.push(formatClock(Date.parse(createdAt), now));
  parts.push(cached ? 'önbellekten' : `${(durationMs / 1000).toFixed(1)} sn`);
  return parts.join(' · ');
}

export const AiAdvice: React.FC<Props> = ({ providers, backend, serviceUrl, ollama, now }) => {
  const styles = useStyles2(getStyles);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AdviceResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasData = providers.some((provider) => provider.groups.length > 0);

  const ask = async () => {
    setLoading(true);
    setError(null);
    try {
      const prompt = buildAdvicePrompt(providers, Date.now());
      const advice = await requestAdvice(serviceUrl, prompt, backend, ollama);
      setResult(advice);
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
        <Button
          size="sm"
          icon={loading ? 'spinner' : 'ai'}
          onClick={ask}
          disabled={loading || !hasData}
          variant="secondary"
        >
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
          <div className={styles.hint}>{adviceDetails(result, now)}</div>
        </>
      )}
    </div>
  );
};

import React, { FormEvent, useId, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Button, Checkbox, Field, Input, RadioButtonGroup, TextArea, useStyles2 } from '@grafana/ui';
import { AI_BACKEND_LABELS, AiBackend, requestTask, TaskResult } from '../ai';

interface Props {
  defaultBackend: AiBackend;
  serviceUrl: string;
}

type RunState =
  | { status: 'idle' | 'running' }
  | { status: 'done'; result: TaskResult }
  | { status: 'error'; message: string };

const backendOptions = [
  { value: 'codex' as const, label: AI_BACKEND_LABELS.codex },
  { value: 'ollama' as const, label: AI_BACKEND_LABELS.ollama },
];

const getStyles = (theme: GrafanaTheme2) => ({
  box: css`
    border: 1px solid ${theme.colors.border.medium};
    border-radius: ${theme.shape.radius.default};
    padding: ${theme.spacing(1, 1.5)};
  `,
  summary: css`
    cursor: pointer;
    font-weight: ${theme.typography.fontWeightMedium};
  `,
  fields: css`
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(1)};
    margin: ${theme.spacing(1, 0, 0)};
    min-width: 0;
    padding: 0;
    border: 0;
  `,
  row: css`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: ${theme.spacing(1, 2)};
  `,
  hint: css`
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
  error: css`
    color: ${theme.colors.error.text};
  `,
  result: css`
    margin-top: ${theme.spacing(1.5)};
    padding-top: ${theme.spacing(1)};
    border-top: 1px solid ${theme.colors.border.weak};
  `,
  answer: css`
    max-height: 260px;
    overflow: auto;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    margin: ${theme.spacing(1, 0, 0)};
  `,
});

export const TaskRunner: React.FC<Props> = ({ defaultBackend, serviceUrl }) => {
  const styles = useStyles2(getStyles);
  const id = useId();
  const [prompt, setPrompt] = useState('');
  const [selectedBackend, setSelectedBackend] = useState<AiBackend>();
  const [verify, setVerify] = useState(false);
  const [arrayField, setArrayField] = useState('oneriler');
  const [itemCount, setItemCount] = useState('3');
  const [state, setState] = useState<RunState>({ status: 'idle' });
  const backend = selectedBackend ?? defaultBackend;
  const running = state.status === 'running';

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (running || !prompt.trim()) {
      return;
    }

    setState({ status: 'running' });
    try {
      const verification = verify ? { arrayField: arrayField.trim(), itemCount: Number(itemCount) } : undefined;
      const result = await requestTask(serviceUrl, { prompt: prompt.trim(), backend, verification });
      setState({ status: 'done', result });
    } catch (err) {
      setState({ status: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const result = state.status === 'done' ? state.result : null;
  const checks = result?.verification;

  return (
    <details className={styles.box} data-testid="task-runner">
      <summary className={styles.summary}>Prompt yaz</summary>
      <form onSubmit={submit}>
        <fieldset className={styles.fields} disabled={running}>
          <Field label="Prompt" htmlFor={`${id}-prompt`}>
            <TextArea
              id={`${id}-prompt`}
              value={prompt}
              onChange={(event) => setPrompt(event.currentTarget.value)}
              placeholder="Bir Grafana panelini daha okunur hâle getirmek için üç öneri yaz."
              rows={3}
              maxLength={4000}
              required
            />
          </Field>
          <div className={styles.row}>
            <RadioButtonGroup<AiBackend>
              id={`${id}-backend`}
              aria-label="Yapay zekâ modeli"
              options={backendOptions}
              value={backend}
              onChange={setSelectedBackend}
            />
            <span className={styles.hint}>
              {backend === 'codex' ? 'Bu istek Codex kotasını kullanır.' : 'Ollama yerel çalışır ve kota kullanmaz.'}
            </span>
          </div>
          <div>
            <Checkbox
              id={`${id}-verify`}
              label="JSON çıktısını doğrula"
              value={verify}
              onChange={(e) => setVerify(e.currentTarget.checked)}
            />
          </div>
          {verify && (
            <div className={styles.row}>
              <Field label="Liste alanı" htmlFor={`${id}-array`}>
                <Input
                  id={`${id}-array`}
                  value={arrayField}
                  onChange={(e) => setArrayField(e.currentTarget.value)}
                  maxLength={80}
                  required
                />
              </Field>
              <Field label="Beklenen öğe sayısı" htmlFor={`${id}-count`}>
                <Input
                  id={`${id}-count`}
                  type="number"
                  min={1}
                  max={20}
                  step={1}
                  width={12}
                  value={itemCount}
                  onChange={(e) => setItemCount(e.currentTarget.value)}
                  required
                />
              </Field>
            </div>
          )}
          <div>
            <Button type="submit" size="sm" icon={running ? 'spinner' : undefined} disabled={running || !prompt.trim()}>
              {running ? 'Çalışıyor…' : 'Promptu gönder'}
            </Button>
          </div>
        </fieldset>
      </form>
      {running && (
        <span className={styles.hint} role="status">
          Modelden yanıt bekleniyor.
        </span>
      )}
      {state.status === 'error' && (
        <div className={styles.error} role="alert">
          Görev tamamlanamadı. {state.message}
        </div>
      )}
      {result && (
        <div className={styles.result}>
          <div role="status">
            <strong>Yanıt alındı</strong> · {result.model === 'codex' ? AI_BACKEND_LABELS.codex : result.model} ·{' '}
            {(result.durationMs / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sn
            {checks && (
              <div className={checks.validJson && checks.itemCountMatches ? styles.hint : styles.error}>
                {Number(checks.validJson) + Number(checks.itemCountMatches)}/2 koşul sağlandı.{' '}
                {checks.validJson ? 'Yanıt JSON biçimine uygun.' : 'JSON ayrıştırılamadı.'}{' '}
                {checks.itemCountMatches
                  ? 'Liste beklenen sayıda öğe içeriyor.'
                  : 'Liste bulunamadı veya öğe sayısı beklenenden farklı.'}
              </div>
            )}
          </div>
          <pre className={styles.answer}>{result.text}</pre>
        </div>
      )}
    </details>
  );
};

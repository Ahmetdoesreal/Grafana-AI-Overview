import React, { FormEvent, useEffect, useId, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Button, Checkbox, Field, Input, RadioButtonGroup, TextArea, useStyles2 } from '@grafana/ui';
import { AiBackend } from '../ai';
import { listTasks, startTask, TASK_BACKEND_LABELS, TaskBackend, TaskList } from '../tasks';
import { TaskActivity } from './TaskActivity';

interface Props {
  defaultBackend: AiBackend;
  serviceUrl: string;
}

const backendHints: Record<TaskBackend, string> = {
  codex: 'Bu istek Codex kotasını kullanır.',
  ollama: 'Ollama yerel çalışır ve kota kullanmaz.',
  claude: 'Bu istek Claude hesabınızdaki kotayı kullanır.',
  antigravity: 'Bu istek Antigravity SDK üzerinden Gemini API kotasını kullanır.',
};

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
});

export const TaskRunner: React.FC<Props> = ({ defaultBackend, serviceUrl }) => {
  const styles = useStyles2(getStyles);
  const id = useId();
  const [prompt, setPrompt] = useState('');
  const [selectedBackend, setSelectedBackend] = useState<TaskBackend>();
  const [verify, setVerify] = useState(false);
  const [arrayField, setArrayField] = useState('oneriler');
  const [itemCount, setItemCount] = useState('3');
  const [activity, setActivity] = useState<TaskList>({ backends: ['codex', 'ollama'], tasks: [] });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [version, setVersion] = useState(0);
  const backend = selectedBackend ?? defaultBackend;
  const backendOptions = activity.backends.map((value) => ({ value, label: TASK_BACKEND_LABELS[value] }));

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const latest = await listTasks(serviceUrl, controller.signal);
        if (!controller.signal.aborted) {
          setActivity(latest);
          setListError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setListError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!controller.signal.aborted) {
          timer = setTimeout(refresh, 2000);
        }
      }
    };
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [serviceUrl, version]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !prompt.trim()) {
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const verification = verify ? { arrayField: arrayField.trim(), itemCount: Number(itemCount) } : undefined;
      await startTask(serviceUrl, { prompt: prompt.trim(), backend, verification });
      setVersion((previous) => previous + 1);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <details className={styles.box} data-testid="task-runner">
        <summary className={styles.summary}>Prompt yaz</summary>
        <form onSubmit={submit}>
          <fieldset className={styles.fields} disabled={submitting}>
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
              <RadioButtonGroup<TaskBackend>
                id={`${id}-backend`}
                aria-label="Yapay zekâ modeli"
                options={backendOptions}
                value={backend}
                onChange={setSelectedBackend}
              />
              <span className={styles.hint}>{backendHints[backend]}</span>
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
              <Button
                type="submit"
                size="sm"
                icon={submitting ? 'spinner' : undefined}
                disabled={submitting || !prompt.trim()}
              >
                {submitting ? 'Gönderiliyor…' : 'Promptu gönder'}
              </Button>
            </div>
          </fieldset>
        </form>
        {submitError && (
          <div className={styles.error} role="alert">
            Görev gönderilemedi. {submitError}
          </div>
        )}
      </details>
      <TaskActivity tasks={activity.tasks} error={listError} />
    </>
  );
};

import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { formatClock } from '../model';
import { TASK_BACKEND_LABELS, TaskRecord, TaskStatus } from '../tasks';

const statusLabels: Record<TaskStatus, string> = {
  running: 'Çalışıyor',
  waiting: 'Onay bekleniyor',
  completed: 'Yanıt hazır',
  failed: 'Hata',
  interrupted: 'Durduruldu',
};

const getStyles = (theme: GrafanaTheme2) => ({
  section: css`
    padding: ${theme.spacing(0, 1.5)};
  `,
  heading: css`
    font-size: ${theme.typography.body.fontSize};
    margin: 0 0 ${theme.spacing(1)};
  `,
  list: css`
    display: grid;
    gap: ${theme.spacing(0.75)};
  `,
  task: css`
    border: 1px solid ${theme.colors.border.weak};
    border-radius: ${theme.shape.radius.default};
    padding: ${theme.spacing(0.75, 1)};
    overflow-wrap: anywhere;
  `,
  summary: css`
    cursor: pointer;
  `,
  hint: css`
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
  error: css`
    color: ${theme.colors.error.text};
  `,
  answer: css`
    max-height: 260px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    margin: ${theme.spacing(1, 0, 0)};
  `,
});

export const TaskActivity: React.FC<{ tasks: TaskRecord[]; error: string | null }> = ({ tasks, error }) => {
  const styles = useStyles2(getStyles);
  const now = Date.now();
  return (
    <section className={styles.section} aria-label="Görevler" data-testid="task-activity">
      <h3 className={styles.heading}>Görevler</h3>
      {error && (
        <div className={styles.error} role="status">
          {error}
        </div>
      )}
      {!error && tasks.length === 0 && <div className={styles.hint}>Henüz görev kaydı yok.</div>}
      <div className={styles.list}>
        {tasks.map((task) => {
          const { result } = task;
          const verification = result?.verification;
          const status = statusLabels[task.status];
          const provider = TASK_BACKEND_LABELS[task.backend];
          const model = result?.model;
          const end = task.finishedAt ? Date.parse(task.finishedAt) : now;
          const durationMs = result?.durationMs ?? Math.max(0, end - Date.parse(task.createdAt));
          return (
            <details key={task.id} className={styles.task} data-testid={`task-${task.id}`}>
              <summary className={styles.summary}>
                <strong>{task.title}</strong> · {provider} · {status}
                {task.stage !== status && <span className={styles.hint}> · {task.stage}</span>}
              </summary>
              <div className={styles.hint}>
                {task.source === 'client' ? 'İstemci' : 'Panel'} · Son güncelleme{' '}
                {formatClock(Date.parse(task.updatedAt))}
                {` · ${(durationMs / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} sn`}
                {model && model !== provider && model !== task.backend && ` · ${model}`}
              </div>
              {task.error && <div className={styles.error}>{task.error}</div>}
              {verification && (
                <div className={verification.itemCountMatches ? styles.hint : styles.error}>
                  {Number(verification.validJson) + Number(verification.itemCountMatches)}/2 koşul sağlandı.{' '}
                  {verification.validJson ? 'Yanıt JSON biçimine uygun.' : 'JSON ayrıştırılamadı.'}{' '}
                  {verification.itemCountMatches
                    ? 'Liste beklenen sayıda öğe içeriyor.'
                    : 'Liste bulunamadı veya öğe sayısı beklenenden farklı.'}
                </div>
              )}
              {result && <pre className={styles.answer}>{result.text}</pre>}
            </details>
          );
        })}
      </div>
    </section>
  );
};

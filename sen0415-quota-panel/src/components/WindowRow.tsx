import React from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Tooltip, useStyles2, useTheme2 } from '@grafana/ui';
import { formatClock, formatResetStatus, WindowView, windowMessage } from '../model';
import { QuotaOptions } from '../types';

interface Props {
  quota: WindowView;
  options: QuotaOptions;
  now: number;
  accent: string;
}

const getStyles = (theme: GrafanaTheme2) => ({
  window: css`
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(0.5)};
  `,
  windowHead: css`
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: ${theme.spacing(0.75)};
  `,
  value: css`
    font-weight: ${theme.typography.fontWeightBold};
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  `,
  valueSuffix: css`
    font-size: ${theme.typography.bodySmall.fontSize};
    font-weight: ${theme.typography.fontWeightRegular};
    color: ${theme.colors.text.secondary};
  `,
  track: css`
    height: 10px;
    border-radius: 999px;
    background: ${theme.colors.background.canvas};
    outline: 1px solid ${theme.colors.border.weak};
    overflow: hidden;
    cursor: help;
  `,
  fill: css`
    height: 100%;
    border-radius: inherit;
    transition: width 0.4s ease;
    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }
  `,
  meta: css`
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.secondary};
  `,
  warn: css`
    color: ${theme.colors.error.text};
  `,
  ok: css`
    color: ${theme.colors.success.text};
  `,
  muted: css`
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.disabled};
    font-style: italic;
  `,
});

function barColor(used: number, options: QuotaOptions, theme: GrafanaTheme2, accent: string) {
  if (used >= options.criticalThreshold) {
    return theme.colors.error.main;
  }
  if (used >= options.warningThreshold) {
    return theme.colors.warning.main;
  }
  return accent;
}

function rateTooltip(quota: WindowView, expired: boolean): string {
  if (expired) {
    return 'Son ölçüm önceki kota penceresine ait';
  }
  const rates: string[] = [];
  if (quota.averageRatePerHour !== null) {
    rates.push(`Ortalama hız: saatte %${quota.averageRatePerHour}`);
  }
  if (quota.recentRatePerHour !== null) {
    rates.push(`Son dönem hızı: saatte %${quota.recentRatePerHour}`);
  }
  if (rates.length === 0) {
    return 'Hız bilgisi yok';
  }
  return rates.join(' · ');
}

export const WindowRow: React.FC<Props> = ({ quota, options, now, accent }) => {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  const message = windowMessage(quota);

  if (message) {
    return (
      <div className={styles.window} data-testid={`quota-window-${quota.id}`}>
        <div className={styles.windowHead}>
          <span>{quota.title}</span>
          <span className={styles.muted}>{message}</span>
        </div>
      </div>
    );
  }

  // Keep the value between 0 and 100 so the bar never overflows.
  const used = Math.min(100, Math.max(0, quota.usedPercent ?? 0));
  const showRemaining = options.displayMode !== 'used';
  const shown = showRemaining ? 100 - used : used;
  const percentage = Math.round(shown * 10) / 10;
  const color = barColor(used, options, theme, accent);

  const { resetsAt, willExhaustBeforeReset, exhaustsAt } = quota;
  const expired = resetsAt !== null && resetsAt <= now;
  const showForecast = options.showForecast && !expired && willExhaustBeforeReset !== null;

  return (
    <div className={styles.window} data-testid={`quota-window-${quota.id}`}>
      <div className={styles.windowHead}>
        <span>{quota.title}</span>
        <span className={styles.value}>
          %{percentage.toLocaleString('tr-TR')}{' '}
          <span className={styles.valueSuffix}>{showRemaining ? 'kaldı' : 'kullanıldı'}</span>
        </span>
      </div>
      <Tooltip content={rateTooltip(quota, expired)}>
        <div
          className={styles.track}
          role="meter"
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${quota.title} ${showRemaining ? 'kalan' : 'kullanılan'} kota`}
        >
          <div className={styles.fill} style={{ width: `${shown}%`, background: color }} />
        </div>
      </Tooltip>
      {resetsAt === null ? (
        <div className={styles.meta}>Sıfırlanma saati bildirilmedi</div>
      ) : (
        <div className={cx(styles.meta, expired && styles.warn)}>
          {formatResetStatus(resetsAt, now)} ({formatClock(resetsAt, now)}){expired && ' · Yeni ölçüm bekleniyor'}
        </div>
      )}
      {showForecast && (
        <div className={cx(styles.meta, willExhaustBeforeReset ? styles.warn : styles.ok)}>
          {willExhaustBeforeReset && exhaustsAt
            ? `Bu hızla ${formatClock(exhaustsAt, now)} civarı biter`
            : 'Bu hızla sıfırlanmaya kadar yeter'}
        </div>
      )}
    </div>
  );
};

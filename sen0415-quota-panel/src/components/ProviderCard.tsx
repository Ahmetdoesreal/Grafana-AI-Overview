import React, { useId, useState } from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Field, MultiCombobox, RadioButtonGroup, Tooltip, useStyles2, useTheme2 } from '@grafana/ui';
import antigravityLogo from '../img/antigravity.svg';
import chatgptLogo from '../img/chatgpt.png';
import claudeLogo from '../img/claude.png';
import { QuotaOptions } from '../types';
import { formatClock, formatDuration, formatResetStatus, GroupView, ProviderName, ProviderView, WindowView, windowMessage } from '../model';

interface Props {
  provider: ProviderView;
  options: QuotaOptions;
  now: number;
}

const providerVisuals: Record<ProviderName, { logo: string; dark: string; light: string }> = {
  claude: { logo: claudeLogo, dark: '#E59A77', light: '#AD583B' },
  codex: { logo: chatgptLogo, dark: '#60D3AE', light: '#14775C' },
  antigravity: { logo: antigravityLogo, dark: '#7CB5FF', light: '#346BC6' },
};

const getStyles = (theme: GrafanaTheme2) => ({
  card: css`
    background: ${theme.colors.background.secondary};
    border: 1px solid ${theme.colors.border.weak};
    border-top-width: 2px;
    border-radius: ${theme.shape.radius.default};
    padding: ${theme.spacing(1.75)};
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(1.25)};
    min-width: 0;
  `,
  header: css`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: ${theme.spacing(1)};
    flex-wrap: wrap;
  `,
  identity: css`
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1)};
  `,
  logo: css`
    box-sizing: border-box;
    width: 40px;
    height: 40px;
    padding: 4px;
    flex: none;
    object-fit: contain;
    border: 1px solid ${theme.colors.border.weak};
    border-radius: 10px;
    background: ${theme.colors.background.primary};
  `,
  title: css`
    font-size: ${theme.typography.h5.fontSize};
    font-weight: ${theme.typography.fontWeightMedium};
    margin: 0;
  `,
  plan: css`
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.secondary};
    border: 1px solid ${theme.colors.border.weak};
    border-radius: 999px;
    padding: ${theme.spacing(0.25, 0.75)};
    margin-left: auto;
    strong {
      text-transform: capitalize;
    }
  `,
  group: css`
    display: flex;
    flex-direction: column;
    gap: ${theme.spacing(1.25)};
    & + & {
      padding-top: ${theme.spacing(1.25)};
      border-top: 1px solid ${theme.colors.border.weak};
    }
  `,
  groupTitle: css`
    margin: 0;
    font-size: ${theme.typography.bodySmall.fontSize};
    font-weight: ${theme.typography.fontWeightMedium};
  `,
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
  footer: css`
    margin-top: auto;
    padding-top: ${theme.spacing(0.5)};
    border-top: 1px solid ${theme.colors.border.weak};
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.secondary};
  `,
  stale: css`
    color: ${theme.colors.warning.text};
  `,
  error: css`
    color: ${theme.colors.error.text};
    font-size: ${theme.typography.bodySmall.fontSize};
    word-break: break-word;
  `,
});

function pickGroup(provider: ProviderView, selected: string | null, fallback: string): GroupView | undefined {
  const match = (g: GroupView, key: string) => key && (g.id === key || g.name.toLowerCase() === key.toLowerCase());
  return (
    provider.groups.find((g) => selected && match(g, selected)) ??
    provider.groups.find((g) => match(g, fallback)) ??
    provider.groups[0]
  );
}

export const ProviderCard: React.FC<Props> = ({ provider, options, now }) => {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  const visual = providerVisuals[provider.provider];
  const accent = theme.isDark ? visual.dark : visual.light;
  const groupInputId = useId();
  const [selectedGroups, setSelectedGroups] = useState<string[] | null>(null);
  const isAntigravity = provider.provider === 'antigravity';
  const fallback = isAntigravity ? options.defaultAntigravityGroup ?? '' : '';
  const defaultGroup = pickGroup(provider, isAntigravity ? null : selectedGroups?.[0] ?? null, fallback);
  const visibleGroups = isAntigravity && selectedGroups !== null
    ? provider.groups.filter((g) => selectedGroups.includes(g.id))
    : defaultGroup ? [defaultGroup] : [];
  const groupOptions = provider.groups.map((g) => ({ label: g.name, value: g.id }));

  return (
    <section className={styles.card} style={{ borderTopColor: accent }} data-testid={`quota-card-${provider.provider}`} aria-label={provider.title}>
      <div className={styles.header}>
        <div className={styles.identity}>
          <img className={styles.logo} src={visual.logo} width={40} height={40} alt="" />
          <h3 className={styles.title}>{provider.title}</h3>
        </div>
        {provider.plan ? (
          <span className={styles.plan}>Abonelik · <strong>{provider.plan}</strong></span>
        ) : provider.lastSuccessAt && (
          <span className={styles.plan}>Abonelik bilgisi bildirilmedi</span>
        )}
      </div>

      {isAntigravity && groupOptions.length > 0 && (
        <Field label="Model grupları" htmlFor={groupInputId} noMargin>
          <MultiCombobox
            id={groupInputId}
            placeholder="Model grubu seçin"
            options={groupOptions}
            value={visibleGroups.map((g) => g.id)}
            onChange={(values) => setSelectedGroups(values.map((value) => value.value))}
          />
        </Field>
      )}
      {!isAntigravity && groupOptions.length > 1 && defaultGroup && (
        <RadioButtonGroup
          size="sm"
          options={groupOptions}
          value={defaultGroup.id}
          onChange={(id) => setSelectedGroups([id])}
        />
      )}

      {visibleGroups.map((group) => (
        <div key={group.id} className={styles.group} role="group" aria-label={group.name}>
          {visibleGroups.length > 1 && <h4 className={styles.groupTitle}>{group.name}</h4>}
          {group.description && (
            <div className={styles.meta}>{group.description.replace(/^Models within this group:\s*/i, 'Modeller · ')}</div>
          )}
          {group.windows.map((w) => <WindowRow key={w.id} window={w} options={options} now={now} accent={accent} />)}
        </div>
      ))}
      {visibleGroups.length === 0 && !provider.error && (
        <div className={styles.muted}>
          {provider.groups.length > 0 ? 'Gösterilecek model grubu seçin' :
            provider.status === 'pending' ? 'Kota okunuyor…' : 'Veri alınamadı'}
        </div>
      )}

      {(provider.status === 'error' || provider.status === 'stale') && provider.error && (
        <div className={styles.error}>{provider.error}</div>
      )}
      {provider.status === 'missing' && <div className={styles.muted}>Sorgu bu sağlayıcıyı içermiyor</div>}

      <div className={styles.footer}>
        {provider.lastSuccessAt ? (
          <>
            Son başarılı güncelleme: {formatClock(provider.lastSuccessAt, now)}
            {provider.status === 'ok' && provider.cliVersion && <span> · CLI {provider.cliVersion}</span>}
            {provider.status === 'stale' && (
              <span className={styles.stale}> · güncel değil ({formatDuration(now - provider.lastSuccessAt)} önce)</span>
            )}
          </>
        ) : (
          'Henüz başarılı ölçüm yok'
        )}
      </div>
    </section>
  );
};

const WindowRow: React.FC<{ window: WindowView; options: QuotaOptions; now: number; accent: string }> = ({ window: w, options, now, accent }) => {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  const message = windowMessage(w);

  if (message) {
    return (
      <div className={styles.window} data-testid={`quota-window-${w.id}`}>
        <div className={styles.windowHead}>
          <span>{w.title}</span>
          <span className={styles.muted}>{message}</span>
        </div>
      </div>
    );
  }

  const used = Math.min(100, Math.max(0, w.usedPercent ?? 0));
  const resetExpired = w.resetsAt !== null && w.resetsAt <= now;
  const remaining = options.displayMode !== 'used';
  const shown = remaining ? 100 - used : used;
  const percentage = Math.round(shown * 10) / 10;
  const color =
    used >= options.criticalThreshold
      ? theme.colors.error.main
      : used >= options.warningThreshold
        ? theme.colors.warning.main
        : accent;

  const rateText = [
    w.averageRatePerHour !== null ? `Ortalama hız: saatte %${w.averageRatePerHour}` : null,
    w.recentRatePerHour !== null ? `Son dönem hızı: saatte %${w.recentRatePerHour}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className={styles.window} data-testid={`quota-window-${w.id}`}>
      <div className={styles.windowHead}>
        <span>{w.title}</span>
        <span className={styles.value}>
          %{percentage.toLocaleString('tr-TR')} <span className={styles.valueSuffix}>{remaining ? 'kaldı' : 'kullanıldı'}</span>
        </span>
      </div>
      <Tooltip content={resetExpired ? 'Son ölçüm önceki kota penceresine ait' : rateText || 'Hız bilgisi yok'}>
        <div className={styles.track} role="meter" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}
          aria-label={`${w.title} ${remaining ? 'kalan' : 'kullanılan'} kota`}>
          <div className={styles.fill} style={{ width: `${shown}%`, background: color }} />
        </div>
      </Tooltip>
      {w.resetsAt !== null ? (
        <div className={cx(styles.meta, resetExpired && styles.warn)}>
          {formatResetStatus(w.resetsAt, now)} ({formatClock(w.resetsAt, now)})
          {resetExpired && ' · Yeni ölçüm bekleniyor'}
        </div>
      ) : (
        <div className={styles.meta}>Sıfırlanma saati bildirilmedi</div>
      )}
      {options.showForecast && !resetExpired && w.willExhaustBeforeReset !== null && w.usedPercent !== null && (
        <div className={cx(styles.meta, w.willExhaustBeforeReset ? styles.warn : styles.ok)}>
          {w.willExhaustBeforeReset && w.exhaustsAt
            ? `Bu hızla ${formatClock(w.exhaustsAt, now)} civarı biter`
            : 'Bu hızla sıfırlanmaya kadar yeter'}
        </div>
      )}
    </div>
  );
};

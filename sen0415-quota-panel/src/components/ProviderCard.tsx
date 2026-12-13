import React, { useId, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Field, MultiCombobox, RadioButtonGroup, useStyles2, useTheme2 } from '@grafana/ui';
import antigravityLogo from '../img/antigravity.svg';
import chatgptLogo from '../img/chatgpt.png';
import claudeLogo from '../img/claude.png';
import { QuotaOptions } from '../types';
import { formatClock, formatDuration, ProviderName, ProviderView, visibleGroups } from '../model';
import { WindowRow } from './WindowRow';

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
  meta: css`
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.secondary};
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

function emptyGroupMessage(provider: ProviderView): string {
  if (provider.groups.length > 0) {
    return 'Gösterilecek model grubu seçin';
  }
  if (provider.status === 'pending') {
    return 'Kota okunuyor…';
  }
  return 'Veri alınamadı';
}

export const ProviderCard: React.FC<Props> = ({ provider, options, now }) => {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  const groupInputId = useId();
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);

  const visual = providerVisuals[provider.provider];
  const accent = theme.isDark ? visual.dark : visual.light;
  const multiple = provider.provider === 'antigravity';
  const groups = visibleGroups(provider, selectedIds, options.defaultAntigravityGroup);
  const groupOptions = provider.groups.map((group) => ({ label: group.name, value: group.id }));
  const hasError = provider.status === 'error' || provider.status === 'stale';

  return (
    <section
      className={styles.card}
      style={{ borderTopColor: accent }}
      data-testid={`quota-card-${provider.provider}`}
      aria-label={provider.title}
    >
      <div className={styles.header}>
        <div className={styles.identity}>
          <img className={styles.logo} src={visual.logo} width={40} height={40} alt="" />
          <h3 className={styles.title}>{provider.title}</h3>
        </div>
        {provider.plan && (
          <span className={styles.plan}>
            Abonelik · <strong>{provider.plan}</strong>
          </span>
        )}
        {!provider.plan && provider.lastSuccessAt && <span className={styles.plan}>Abonelik bilgisi bildirilmedi</span>}
      </div>

      {multiple && groupOptions.length > 0 && (
        <Field label="Model grupları" htmlFor={groupInputId} noMargin>
          <MultiCombobox
            id={groupInputId}
            placeholder="Model grubu seçin"
            options={groupOptions}
            value={groups.map((group) => group.id)}
            onChange={(values) => setSelectedIds(values.map((item) => item.value))}
          />
        </Field>
      )}
      {!multiple && groupOptions.length > 1 && (
        <RadioButtonGroup
          size="sm"
          options={groupOptions}
          value={groups[0].id}
          onChange={(id) => setSelectedIds([id])}
        />
      )}

      {groups.map((group) => (
        <div key={group.id} className={styles.group} role="group" aria-label={group.name}>
          {groups.length > 1 && <h4 className={styles.groupTitle}>{group.name}</h4>}
          {group.description && (
            <div className={styles.meta}>
              {group.description.replace(/^Models within this group:\s*/i, 'Modeller · ')}
            </div>
          )}
          {group.windows.map((quota) => (
            <WindowRow key={quota.id} quota={quota} options={options} now={now} accent={accent} />
          ))}
        </div>
      ))}

      {groups.length === 0 && !provider.error && <div className={styles.muted}>{emptyGroupMessage(provider)}</div>}
      {hasError && provider.error && <div className={styles.error}>{provider.error}</div>}
      {provider.status === 'missing' && <div className={styles.muted}>Sorgu bu sağlayıcıyı içermiyor</div>}

      <div className={styles.footer}>
        {provider.lastSuccessAt ? (
          <>
            Son başarılı güncelleme: {formatClock(provider.lastSuccessAt, now)}
            {provider.status === 'ok' && provider.cliVersion && <span> · CLI {provider.cliVersion}</span>}
            {provider.status === 'stale' && (
              <span className={styles.stale}>
                {' '}
                · güncel değil ({formatDuration(now - provider.lastSuccessAt)} önce)
              </span>
            )}
          </>
        ) : (
          'Henüz başarılı ölçüm yok'
        )}
      </div>
    </section>
  );
};

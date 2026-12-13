import React, { ChangeEvent, useId } from 'react';
import {
  Button,
  Combobox,
  ComboboxOption,
  Field,
  FieldSet,
  InlineField,
  Input,
  RadioButtonGroup,
  Slider,
  Stack,
} from '@grafana/ui';
import { QueryEditorProps, SelectableValue } from '@grafana/data';
import { DataSource } from '../datasource';
import {
  DEFAULT_QUERY,
  HistoryMetric,
  ProviderName,
  PROVIDER_LABELS,
  PROVIDERS,
  QueryKind,
  QuotaDataSourceOptions,
  QuotaQuery,
} from '../types';

type Props = QueryEditorProps<DataSource, QuotaQuery, QuotaDataSourceOptions>;

const kindOptions: Array<SelectableValue<QueryKind>> = [
  { label: 'Güncel kota', value: 'current', description: 'Her pencerenin son ölçümü (tablo)' },
  { label: 'Geçmiş', value: 'history', description: 'Kaydedilen ölçümler (zaman serisi)' },
];

const metricOptions: Array<SelectableValue<HistoryMetric>> = [
  { label: 'Kalan kota', value: 'remaining' },
  { label: 'Kullanılan kota', value: 'used' },
];

// Mirrors the service defaults in quota-service/src/server.js (CLAUDE_/CODEX_/ANTIGRAVITY_REFRESH_MIN).
const defaultMinutes: Record<ProviderName, number> = {
  claude: 15,
  codex: 5,
  antigravity: 10,
};

const providerOptions: Array<ComboboxOption<QuotaQuery['provider']>> = [
  { label: 'Hepsi', value: 'all' },
  ...PROVIDERS.map((provider) => ({ label: PROVIDER_LABELS[provider], value: provider })),
];

export function QueryEditor({ query: target, onChange, onRunQuery }: Props) {
  const query = { ...DEFAULT_QUERY, ...target };
  const id = useId();
  const providers = query.provider && query.provider !== 'all' ? [query.provider] : PROVIDERS;
  const minutesFor = (provider: ProviderName) => query.refreshMinutes?.[provider] ?? defaultMinutes[provider];

  const update = (patch: Partial<QuotaQuery>) => {
    onChange({ ...query, ...patch });
    onRunQuery();
  };

  const updateMinutes = (provider: ProviderName, minutes?: number) => {
    if (minutes === undefined || minutes === minutesFor(provider)) {
      return;
    }
    update({ refreshMinutes: { ...query.refreshMinutes, [provider]: minutes } });
  };

  return (
    <Stack direction="column" gap={1}>
      <Stack gap={1} wrap="wrap">
        <InlineField label="Veri">
          <RadioButtonGroup options={kindOptions} value={query.kind} onChange={(kind) => update({ kind })} />
        </InlineField>
        <InlineField label="Sağlayıcı" labelWidth={12}>
          <Combobox
            id="query-editor-provider"
            options={providerOptions}
            value={query.provider}
            onChange={(option) => update({ provider: option.value })}
            width={22}
          />
        </InlineField>
        <InlineField
          label="Grup"
          labelWidth={10}
          tooltip="Grup kimliği veya adı (ör. gemini-models). Boş bırakılırsa tüm gruplar gelir. $degisken kullanılabilir."
        >
          <Input
            id="query-editor-group"
            value={query.group ?? ''}
            placeholder="tümü"
            width={22}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onChange({ ...query, group: event.target.value })}
            onBlur={onRunQuery}
          />
        </InlineField>
        {query.kind === 'history' && (
          <InlineField label="Grafik değeri">
            <RadioButtonGroup
              options={metricOptions}
              value={query.historyMetric ?? 'used'}
              onChange={(historyMetric) => update({ historyMetric })}
            />
          </InlineField>
        )}
      </Stack>
      {query.kind === 'current' && (
        <FieldSet label="Kota yenileme aralığı (dakika)">
          {providers.map((provider) => {
            const label = PROVIDER_LABELS[provider];
            const inputId = `${id}-refresh-${provider}`;

            return (
              <div key={provider} style={{ width: 'min(100%, 360px)' }}>
                <Field label={label} htmlFor={inputId}>
                  <Slider
                    inputId={inputId}
                    ariaLabelForHandle={`${label} yenileme aralığı (dakika)`}
                    min={1}
                    max={60}
                    step={1}
                    value={minutesFor(provider)}
                    onAfterChange={(minutes) => updateMinutes(provider, minutes)}
                  />
                </Field>
              </div>
            );
          })}
          {query.refreshMinutes && (
            <Button type="button" size="sm" fill="text" onClick={() => update({ refreshMinutes: undefined })}>
              Servis varsayılanlarına dön
            </Button>
          )}
        </FieldSet>
      )}
    </Stack>
  );
}

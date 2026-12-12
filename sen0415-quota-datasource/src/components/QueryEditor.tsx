import React, { ChangeEvent, useId } from 'react';
import { Button, Combobox, ComboboxOption, Field, FieldSet, InlineField, Input, RadioButtonGroup, Slider, Stack } from '@grafana/ui';
import { QueryEditorProps, SelectableValue } from '@grafana/data';
import { DataSource } from '../datasource';
import { DEFAULT_QUERY, HistoryMetric, ProviderName, PROVIDER_LABELS, PROVIDERS, QueryKind, QuotaDataSourceOptions, QuotaQuery } from '../types';

type Props = QueryEditorProps<DataSource, QuotaQuery, QuotaDataSourceOptions>;

const kindOptions: Array<SelectableValue<QueryKind>> = [
  { label: 'Güncel kota', value: 'current', description: 'Her pencerenin son ölçümü (tablo)' },
  { label: 'Geçmiş', value: 'history', description: 'Kaydedilen ölçümler (zaman serisi)' },
];

const metricOptions: Array<SelectableValue<HistoryMetric>> = [
  { label: 'Kalan kota', value: 'remaining' },
  { label: 'Kullanılan kota', value: 'used' },
];

const providerMinutes: Record<ProviderName, number> = {
  claude: 15,
  codex: 5,
  antigravity: 10,
};

const providerOptions: Array<ComboboxOption<QuotaQuery['provider']>> = [
  { label: 'Hepsi', value: 'all' },
  ...PROVIDERS.map((provider) => ({ label: PROVIDER_LABELS[provider], value: provider })),
];

export function QueryEditor({ query, onChange, onRunQuery }: Props) {
  const q = { ...DEFAULT_QUERY, ...query } as QuotaQuery;
  const id = useId();
  const providers = q.provider && q.provider !== 'all' ? [q.provider] : PROVIDERS;

  const update = (patch: Partial<QuotaQuery>) => {
    onChange({ ...q, ...patch });
    onRunQuery();
  };

  return (
    <Stack direction="column" gap={1}>
      <Stack gap={1} wrap="wrap">
        <InlineField label="Veri">
          <RadioButtonGroup options={kindOptions} value={q.kind} onChange={(kind) => update({ kind })} />
        </InlineField>
        <InlineField label="Sağlayıcı" labelWidth={12}>
          <Combobox
            id="query-editor-provider"
            options={providerOptions}
            value={q.provider}
            onChange={(v) => update({ provider: v.value })}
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
            value={q.group ?? ''}
            placeholder="tümü"
            width={22}
            onChange={(e: ChangeEvent<HTMLInputElement>) => onChange({ ...q, group: e.target.value })}
            onBlur={onRunQuery}
          />
        </InlineField>
        {q.kind === 'history' && (
          <InlineField label="Grafik değeri">
            <RadioButtonGroup options={metricOptions} value={q.historyMetric ?? 'used'} onChange={(historyMetric) => update({ historyMetric })} />
          </InlineField>
        )}
      </Stack>
      {q.kind === 'current' && (
        <FieldSet label="Kota yenileme aralığı (dakika)">
          {providers.map((provider) => {
            const label = PROVIDER_LABELS[provider];
            const value = q.refreshMinutes?.[provider] ?? providerMinutes[provider];

            return (
              <div key={provider} style={{ width: 'min(100%, 360px)' }}>
                <Field label={label} htmlFor={`${id}-refresh-${provider}`}>
                  <Slider
                    inputId={`${id}-refresh-${provider}`}
                    ariaLabelForHandle={`${label} yenileme aralığı (dakika)`}
                    min={1}
                    max={60}
                    step={1}
                    value={value}
                    onAfterChange={(minutes) => {
                      if (minutes !== undefined && minutes !== value) {
                        update({ refreshMinutes: { ...q.refreshMinutes, [provider]: minutes } });
                      }
                    }}
                  />
                </Field>
              </div>
            );
          })}
          {q.refreshMinutes && (
            <Button type="button" size="sm" fill="text" onClick={() => update({ refreshMinutes: undefined })}>
              Servis varsayılanlarına dön
            </Button>
          )}
        </FieldSet>
      )}
    </Stack>
  );
}

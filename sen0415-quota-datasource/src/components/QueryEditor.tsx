import React, { ChangeEvent } from 'react';
import { Combobox, ComboboxOption, InlineField, Input, RadioButtonGroup, Stack } from '@grafana/ui';
import { QueryEditorProps, SelectableValue } from '@grafana/data';
import { DataSource } from '../datasource';
import { DEFAULT_QUERY, QueryKind, QuotaDataSourceOptions, QuotaQuery } from '../types';

type Props = QueryEditorProps<DataSource, QuotaQuery, QuotaDataSourceOptions>;

const kindOptions: Array<SelectableValue<QueryKind>> = [
  { label: 'Güncel kota', value: 'current', description: 'Her pencerenin son ölçümü (tablo)' },
  { label: 'Geçmiş', value: 'history', description: 'Kaydedilen ölçümler (zaman serisi)' },
];

const providerOptions: Array<ComboboxOption<QuotaQuery['provider']>> = [
  { label: 'Hepsi', value: 'all' },
  { label: 'Claude', value: 'claude' },
  { label: 'ChatGPT / Codex', value: 'codex' },
  { label: 'Antigravity', value: 'antigravity' },
];

export function QueryEditor({ query, onChange, onRunQuery }: Props) {
  const q = { ...DEFAULT_QUERY, ...query } as QuotaQuery;

  const update = (patch: Partial<QuotaQuery>) => {
    onChange({ ...q, ...patch });
    onRunQuery();
  };

  return (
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
    </Stack>
  );
}

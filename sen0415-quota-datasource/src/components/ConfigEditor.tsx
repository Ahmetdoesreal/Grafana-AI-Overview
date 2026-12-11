import React, { ChangeEvent } from 'react';
import { InlineField, Input, Text } from '@grafana/ui';
import { DataSourcePluginOptionsEditorProps } from '@grafana/data';
import { DEFAULT_SERVICE_URL, QuotaDataSourceOptions } from '../types';
import { COURSE_LABEL, DEVELOPER_NAME } from '../constants';

interface Props extends DataSourcePluginOptionsEditorProps<QuotaDataSourceOptions> {}

export function ConfigEditor({ onOptionsChange, options }: Props) {
  const { jsonData } = options;

  const onUrlChange = (event: ChangeEvent<HTMLInputElement>) => {
    onOptionsChange({ ...options, jsonData: { ...jsonData, serviceUrl: event.target.value } });
  };

  return (
    <>
      <InlineField
        label="Servis adresi"
        labelWidth={16}
        interactive
        tooltip="Yerel quota-service adresi. Tarayıcı bu adrese doğrudan bağlanır."
      >
        <Input
          id="config-editor-service-url"
          onChange={onUrlChange}
          value={jsonData.serviceUrl ?? ''}
          placeholder={DEFAULT_SERVICE_URL}
          width={40}
        />
      </InlineField>
      <div data-testid="developer-credit">
        <Text color="secondary" variant="bodySmall">
          Developed by {DEVELOPER_NAME} · {COURSE_LABEL}
        </Text>
      </div>
    </>
  );
}

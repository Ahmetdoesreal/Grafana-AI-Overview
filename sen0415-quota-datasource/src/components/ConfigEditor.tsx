import React, { useState } from 'react';
import { Alert, Button, FieldSet, InlineField, Input, Stack, Text } from '@grafana/ui';
import { DataSourcePluginOptionsEditorProps } from '@grafana/data';
import { DEFAULT_SERVICE_URL, QuotaDataSourceOptions } from '../types';
import { COURSE_LABEL, DEVELOPER_NAME } from '../constants';

interface Props extends DataSourcePluginOptionsEditorProps<QuotaDataSourceOptions> {}

export function ConfigEditor({ onOptionsChange, options }: Props) {
  const { jsonData } = options;
  const { serviceUrl, ollama = {} } = jsonData;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const update = (fields: Partial<QuotaDataSourceOptions>) => {
    setResult(null);
    onOptionsChange({ ...options, jsonData: { ...jsonData, ...fields } });
  };

  const testConnection = async () => {
    setTesting(true);
    setResult(null);
    const url = (serviceUrl?.trim() || DEFAULT_SERVICE_URL).replace(/\/+$/, '');
    try {
      const response = await fetch(`${url}/api/ai/ollama/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ollama }),
        signal: AbortSignal.timeout(8000),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || body.status !== 'ok') {
        setResult({
          ok: false,
          message: body.error ?? `Kota servisi geçerli bir test sonucu döndürmedi (HTTP ${response.status}).`,
        });
        return;
      }
      setResult({ ok: true, message: `${body.model} hazır · ${body.url}` });
    } catch {
      setResult({ ok: false, message: `Kota servisine ulaşılamadı veya test zaman aşımına uğradı (${url}).` });
    } finally {
      setTesting(false);
    }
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
          onChange={(event) => update({ serviceUrl: event.currentTarget.value })}
          value={serviceUrl ?? ''}
          placeholder={DEFAULT_SERVICE_URL}
          disabled={testing}
          width={40}
        />
      </InlineField>
      <FieldSet label="Ollama bağlantı ayarları">
        <InlineField
          label="Ollama API adresi"
          labelWidth={24}
          tooltip="Kota servisinin erişebildiği yerel Ollama adresi. Boşsa servisin OLLAMA_URL ayarı kullanılır."
        >
          <Input
            id="config-editor-ollama-url"
            value={ollama.url ?? ''}
            onChange={(event) => update({ ollama: { ...ollama, url: event.currentTarget.value } })}
            placeholder="Servisin varsayılanı (OLLAMA_URL)"
            disabled={testing}
            width={40}
          />
        </InlineField>
        <InlineField
          label="Ollama modeli"
          labelWidth={24}
          tooltip="Modelin tam etiketi. Boşsa servisin OLLAMA_MODEL ayarı kullanılır."
        >
          <Input
            id="config-editor-ollama-model"
            value={ollama.model ?? ''}
            onChange={(event) => update({ ollama: { ...ollama, model: event.currentTarget.value } })}
            placeholder="Servisin varsayılanı (OLLAMA_MODEL)"
            disabled={testing}
            width={40}
          />
        </InlineField>
        <Stack direction="column" alignItems="flex-start" gap={1}>
          <Button type="button" variant="secondary" onClick={testConnection} disabled={testing}>
            {testing ? 'Test ediliyor…' : 'Ollama bağlantısını test et'}
          </Button>
          {result && (
            <Alert
              title={result.ok ? 'Ollama bağlantısı başarılı' : 'Ollama bağlantısı başarısız'}
              severity={result.ok ? 'success' : 'error'}
            >
              {result.message}
            </Alert>
          )}
        </Stack>
      </FieldSet>
      <div data-testid="developer-credit">
        <Text color="secondary" variant="bodySmall">
          Developed by {DEVELOPER_NAME} · {COURSE_LABEL}
        </Text>
      </div>
    </>
  );
}

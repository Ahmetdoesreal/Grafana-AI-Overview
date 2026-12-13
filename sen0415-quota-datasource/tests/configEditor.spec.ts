import { test, expect } from '@grafana/plugin-e2e';

test('smoke: config editor shows the service address and the developers', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  page,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yml' });
  await createDataSourceConfigPage({ type: ds.type });
  await expect(page.getByRole('textbox', { name: 'Servis adresi' })).toBeVisible();
  await expect(page.getByTestId('developer-credit')).toContainText('Ahmet Deniz Sezgin');
});

test('"Save & test" reports an error when the quota service is unreachable', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  selectors,
  page,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yml' });
  const configPage = await createDataSourceConfigPage({ type: ds.type });
  await page.getByRole('textbox', { name: 'Servis adresi' }).fill('http://127.0.0.1:9');
  // An unreachable service never returns the health response that saveAndTest waits for.
  await configPage.getByGrafanaSelector(selectors.pages.DataSource.saveAndTest).click();
  await expect(configPage).toHaveAlert('error', { hasText: 'Kota servisine ulaşılamadı' });
});

test('tests Ollama settings and saves them with the data source', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  selectors,
  page,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yml' });
  const configPage = await createDataSourceConfigPage({ type: ds.type });
  const url = 'http://192.168.1.10:11434';
  const model = 'qwen3.5:9b-mtp-nvfp4';
  await page.route('**/api/health', async (route) => {
    if (!route.request().url().startsWith('http://127.0.0.1:8787/')) {
      return route.fallback();
    }
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { status: 'ok', providers: ['codex'] },
    });
  });
  await page.route('**/api/ai/ollama/test', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'POST',
        },
      });
    }
    expect(route.request().postDataJSON()).toEqual({ ollama: { url, model } });
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { status: 'ok', url, model } });
  });
  await page.getByRole('textbox', { name: 'Ollama API adresi' }).fill(url);
  await page.getByRole('textbox', { name: 'Ollama modeli' }).fill(model);
  await page.getByRole('button', { name: 'Ollama bağlantısını test et' }).click();
  await expect(configPage).toHaveAlert('success', { hasText: model });
  await configPage.getByGrafanaSelector(selectors.pages.DataSource.saveAndTest).click();
  await expect(configPage).toHaveAlert('success', { hasText: 'Kota servisi çalışıyor' });
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Ollama API adresi' })).toHaveValue(url);
  await expect(page.getByRole('textbox', { name: 'Ollama modeli' })).toHaveValue(model);
});

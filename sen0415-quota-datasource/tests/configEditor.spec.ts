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

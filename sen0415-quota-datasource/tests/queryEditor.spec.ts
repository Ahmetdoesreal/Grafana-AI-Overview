import { test, expect } from '@grafana/plugin-e2e';

test('smoke: query editor shows provider and group fields', async ({ panelEditPage, readProvisionedDataSource }) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yml' });
  await panelEditPage.datasource.set(ds.name);
  const row = panelEditPage.getQueryEditorRow('A');
  await expect(row.getByRole('combobox', { name: 'Sağlayıcı' })).toBeVisible();
  await expect(row.getByRole('textbox', { name: 'Grup' })).toBeVisible();
});

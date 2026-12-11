import { test, expect } from '@grafana/plugin-e2e';

// These tests need the quota-service running on 127.0.0.1:8787 (see quota-service/README.md).

test('shows the three provider cards and the developers', async ({ gotoDashboardPage, readProvisionedDashboard, page }) => {
  const dashboard = await readProvisionedDashboard({ fileName: 'dashboard.json' });
  await gotoDashboardPage(dashboard);
  for (const provider of ['claude', 'codex', 'antigravity']) {
    await expect(page.getByTestId(`quota-card-${provider}`)).toBeVisible();
  }
  await expect(page.getByTestId('developer-credit')).toContainText('Ahmet Deniz Sezgin');
});

test('shows a hint when the panel has no quota data', async ({ panelEditPage, page }) => {
  await panelEditPage.setVisualization('AI Kota Monitörü');
  await expect(page.getByTestId('quota-panel-no-data')).toBeVisible();
});

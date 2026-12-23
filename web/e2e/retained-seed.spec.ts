import { test, expect, openReady } from './fixtures';

test('leaves the ICD-11 dataset and ICF catalog stored for the restart check', async ({ page }) => {
  await openReady(page, '/catalogs');
  const icf = page.getByRole('region', { name: 'ICF', exact: true });
  await icf.getByRole('button', { name: 'Download' }).click();
  await expect(icf.getByText('Available offline')).toBeVisible();
  await page.getByRole('link', { name: 'About, data version and licence' }).click();
  await expect(page.getByRole('heading', { name: 'Data version' })).toBeVisible();
  await expect(page.locator('.about')).toContainText('2026-01');
});

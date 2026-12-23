import { test, expect, search, searchBox } from './fixtures';

test('opens the stored ICD-11 dataset and ICF catalog without setup after the app restart', async ({ page }) => {
  const thisSecond = Math.floor(Date.now() / 1000) * 1000;
  await page.goto('/about');
  await expect(page.getByRole('heading', { name: 'Data version' })).toBeVisible({ timeout: 60_000 });
  // A new download during this case would show a save time from this second or later.
  const saved = Date.parse(await page.locator('dt:text-is("Saved") + dd').innerText());
  expect(saved).toBeGreaterThan(0);
  expect(saved).toBeLessThan(thisSecond);

  await page.getByRole('link', { name: 'Catalogs', exact: true }).click();
  await expect(page.getByRole('region', { name: 'ICF', exact: true }).getByText('Available offline')).toBeVisible();

  await page.context().setOffline(true);
  await search(page, 'bell palsy');
  await expect(page.getByRole('region', { name: 'ICD-11 results' }).getByRole('link', { name: 'Bell palsy', exact: true }).first()).toBeVisible();
  await searchBox(page).fill('d450');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('region', { name: 'ICF results' }).getByRole('link', { name: 'Walking', exact: true })).toBeVisible();
});

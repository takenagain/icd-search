import { test, expect, searchBox } from './fixtures';

test('first visit completes visible dataset setup and opens ICD-11 search', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Setting up ICD-11 search' })).toBeVisible();
  for (const step of ['manifest', 'storage', 'download', 'verify', 'store', 'index']) {
    await expect(page.locator(`li.step[data-step="${step}"]`)).toBeVisible();
  }
  await expect(page.locator('.attribution')).toContainText('CC BY-ND 3.0 IGO');
  await expect(searchBox(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('link', { name: 'About, data version and licence' })).toBeVisible();
});

test('a second visit and clearing local data work through the visible UI', async ({ page }) => {
  await page.goto('/');
  await expect(searchBox(page)).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(searchBox(page)).toBeVisible();

  await page.getByRole('link', { name: 'About, data version and licence' }).click();
  await expect(page.getByRole('heading', { name: 'Data version' })).toBeVisible();
  await expect(page.locator('.about')).toContainText('2026-01');
  await expect(page.locator('.about')).toContainText('37,211');
  await expect(page.locator('.about')).toContainText('MIT licence');
  await expect(page.locator('.about')).toContainText('does not cover the WHO data');

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear local data' }).click();
  await expect(page.getByRole('heading', { name: 'Setting up ICD-11 search' })).toBeVisible({ timeout: 30_000 });
  await expect(searchBox(page)).toBeVisible({ timeout: 60_000 });
});

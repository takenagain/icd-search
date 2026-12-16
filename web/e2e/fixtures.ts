import { test, expect, type Page } from '@playwright/test';

export { test, expect };

export const searchBox = (page: Page) => page.getByRole('combobox', { name: 'Search ICD-11' });

/** Open a path and wait until setup has finished and the app is interactive. */
export async function openReady(page: Page, path = '/') {
  await page.goto(path);
  await expect(searchBox(page)).toBeVisible({ timeout: 60_000 });
}

export async function search(page: Page, q: string) {
  await searchBox(page).fill(q);
  await searchBox(page).press('Enter');
  await expect(page.locator('.result').first()).toBeVisible();
}

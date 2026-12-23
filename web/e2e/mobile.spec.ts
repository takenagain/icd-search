import { test, expect, openReady, search, searchBox } from './fixtures';
import type { Locator, Page } from '@playwright/test';

async function expectMainFits(page: import('@playwright/test').Page) {
  const main = page.getByRole('main');
  await expect(main).toBeVisible();
  const box = await main.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
}

async function expectVisibleFits(page: Page, locator: Locator) {
  await expect(locator).toBeVisible();
  await expect(locator).toBeInViewport({ ratio: 0.8 });
  const box = await locator.boundingBox();
  const width = page.viewportSize()!.width;
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
}

test('mobile: home, results and code pages keep main content within the viewport', async ({ page }) => {
  await openReady(page);
  await expectMainFits(page);
  await search(page, 'hypertension');
  await expectMainFits(page);
  await page.locator('.result h3 a').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectMainFits(page);
  await expect(searchBox(page)).toBeVisible();
});

test('mobile: the chapter browser folds away and fits the screen when opened', async ({ page }) => {
  await openReady(page);
  const toggle = page.getByRole('button', { name: 'Browse ICD-11', exact: true });
  const filter = page.getByRole('searchbox', { name: 'Filter by title or code' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout: 3000 });
  await expect(filter).toBeHidden();
  await toggle.click();
  await expect(filter).toBeVisible();
  await filter.click();
  await filter.fill('respiratory');
  const match = page.getByRole('link', { name: /12 Diseases of the respiratory system/ });
  const folders = page.getByRole('checkbox', { name: 'Folders only' });
  const foldersLabel = page.locator('.browse-folders');
  const matches = page.locator('.browse-matches > li');
  const status = page.getByRole('status');
  await expect(match).toBeVisible();
  await match.scrollIntoViewIfNeeded();
  await expectVisibleFits(page, page.getByRole('complementary', { name: 'Browse ICD-11' }));
  await expectVisibleFits(page, filter);
  await expectVisibleFits(page, foldersLabel);
  await expectVisibleFits(page, folders);
  await expectVisibleFits(page, match);
  await expectMainFits(page);
  const initialMatchCount = await matches.count();
  expect(initialMatchCount).toBeGreaterThan(0);
  await folders.check();
  await expect(folders).toBeChecked();
  await expect(status).not.toHaveText('Filtering…');
  const folderMatchCount = await matches.count();
  expect(folderMatchCount).toBeGreaterThan(0);
  expect(folderMatchCount).toBeLessThan(initialMatchCount);
  await expect(match).toBeVisible();
  await match.scrollIntoViewIfNeeded();
  await expectVisibleFits(page, match);
  await match.click();
  await expect(page.getByRole('heading', {
    level: 1,
    name: 'Diseases of the respiratory system',
    exact: true,
  })).toBeVisible();
  const chapterChip = page.locator('.code-head .kindline .chip.big');
  await expect(chapterChip).toBeVisible();
  await expect(chapterChip).toHaveText('12');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(filter).toBeHidden();
  await expect(searchBox(page)).toBeVisible();
});

import { test, expect, openReady } from './fixtures';

test('graph view exposes related codes and clicking a visible code recentres the graph', async ({ page }) => {
  await openReady(page, '/graph/BA00');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Essential hypertension');
  await expect(page.getByRole('list', { name: 'Edge styles' })).toContainText('Hierarchy (parent to child)');
  await expect(page.getByRole('list', { name: 'Edge styles' })).toContainText('Exclusion');
  const child = page.getByRole('link', { name: /BA00\.1 Isolated diastolic hypertension/ });
  await expect(child).toBeVisible();
  await child.click();
  await expect(page).toHaveURL(/\/graph\/BA00\.1$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Isolated diastolic hypertension');
});

test('graph neighbours can be expanded with the keyboard', async ({ page }) => {
  await openReady(page, '/graph/01');
  const neighbour = page.getByRole('link', { name: /^block Gastroenteritis or colitis of infectious origin\./ });
  await expect(neighbour).toBeVisible();
  await neighbour.focus();
  await page.keyboard.press('e');
  await expect(page.locator('.graph-tools').getByRole('status')).toContainText('Showing 5 of 5 children for Gastroenteritis or colitis of infectious origin');
});

test('the graph offers more related codes through its visible More control', async ({ page }) => {
  await openReady(page, '/graph/2063870164');
  const more = page.getByRole('link', { name: /^Show more: \+\d+ more/ });
  await expect(more).toBeVisible();
  const status = page.locator('.graph-tools').getByRole('status');
  await expect(status).toContainText('Showing 24 of 299 children for Other local antifungal, anti-infective and anti-inflammatory drugs');
  await more.click();
  await expect(status).toContainText('Showing 48 of 299 children for Other local antifungal, anti-infective and anti-inflammatory drugs');
  await expect(page.getByRole('link', { name: /^Show more: \+\d+ more/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fit graph to view' })).toBeEnabled();
});

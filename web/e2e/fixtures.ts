import { test as base, expect, type Page } from '@playwright/test';

import { readRuntimeEvidenceBoundary } from '../scripts/runtime-evidence-producer.mjs';
import { startFromFirstVisit } from './retained-profile';
export { expect };
export const test = process.env.E2E_MODE === 'local-acceptance' ? base.extend({
  context: async ({ playwright, contextOptions }, use, testInfo) => {
    const admission = readRuntimeEvidenceBoundary('Playwright configuration');
    const context = await playwright.chromium.launchPersistentContext(admission.profile.directory, {
      ...contextOptions, ...testInfo.project.use,
      executablePath: admission.browser.executablePath,
      env: { PATH: '/usr/bin:/bin', TMPDIR: admission.artifacts.temporaryDirectory },
      baseURL: admission.origin, ignoreHTTPSErrors: false,
    });
    const deadlineTimer = setTimeout(() => { void context.close(); }, Math.max(0, Date.parse(admission.expiresAt) - Date.now()));
    try {
      if (!testInfo.project.name.startsWith('retained-')) {
        const page = await context.newPage();
        await startFromFirstVisit(page);
        await page.close();
      }
      await use(context);
    }
    finally {
      clearTimeout(deadlineTimer);
      await context.close();
      if (JSON.stringify(readRuntimeEvidenceBoundary('completion')) !== JSON.stringify(admission)) throw new Error('Icdex allocation changed during browser actions');
    }
  },
}) : base;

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

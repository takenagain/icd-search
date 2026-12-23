import type { Page } from '@playwright/test';

/**
 * Every local case shares one retained browser profile, while each required case is written for a first visit.
 * Return to that state the way a person would: with the app's own "Clear local data" control.
 */
export async function startFromFirstVisit(page: Page) {
  const setup = page.getByRole('heading', { name: 'Setting up ICD-11 search' });
  const clear = page.getByRole('button', { name: 'Clear local data' });
  await page.goto('/about');
  await setup.or(clear).waitFor({ timeout: 60_000 });
  if (await clear.isVisible()) {
    page.once('dialog', (dialog) => dialog.accept());
    await clear.click();
    await setup.waitFor({ timeout: 30_000 });
  }
  // Setup starts by itself. Leave before it completes, so the case sees its own first visit.
  await page.goto('about:blank');
}

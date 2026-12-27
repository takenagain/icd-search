import { test, expect, openReady, searchBox } from './fixtures';

test('installs ICF on demand and follows an official WHO cross-reference offline', async ({ page }) => {
  const downloads: string[] = [];
  page.on('request', (req) => {
    if (/\/data\/icf\..*\.ndjson$/.test(req.url())) downloads.push(req.url());
  });
  await openReady(page);
  expect(downloads).toHaveLength(0);
  await page.getByRole('link', { name: 'Catalogs', exact: true }).click({ timeout: 4000 });
  const icf = page.getByRole('region', { name: 'ICF', exact: true });
  await icf.getByRole('button', { name: 'Download' }).click();
  await expect(icf.getByText('Available offline')).toBeVisible();
  expect(downloads).toHaveLength(1);

  await page.reload();
  await expect(icf.getByText('Available offline')).toBeVisible();
  await page.context().setOffline(true);
  await searchBox(page).fill('d450');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('region', { name: 'ICF results' }).getByRole('link', { name: 'Walking', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Walking', exact: true })).toBeVisible();
  const related = page.getByRole('region', { name: 'ICD-11 cross-references' });
  const walking = related.getByRole('link', { name: 'VW13 Walking' });
  await expect(walking).toHaveAttribute('href', '/code/VW13');
  await walking.click();
  await expect(page.getByRole('region', { name: 'Related catalog entries' }).getByRole('link', { name: 'd450 Walking' })).toBeVisible();
  expect(downloads).toHaveLength(1);
});

test('finds medicines and interventions from one search form with source-specific links', async ({ page }) => {
  await openReady(page, '/catalogs');
  for (const name of ['Essential Medicines', 'ICHI']) {
    const catalog = page.getByRole('region', { name, exact: true });
    await catalog.getByRole('button', { name: 'Download' }).click();
    await expect(catalog.getByText('Available offline')).toBeVisible();
  }

  await searchBox(page).fill('aciclovir');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('region', { name: 'Essential Medicines results' }).getByRole('link', { name: 'aciclovir', exact: true }).click();
  const indication = page.getByRole('region', { name: 'ICD-11 cross-references' }).getByRole('link', { name: /^1F00\.10 / });
  await expect(indication).toHaveAttribute('href', '/code/1F00.10');
  await indication.click();
  await expect(page.getByRole('region', { name: 'Related catalog entries' }).getByRole('link', { name: 'aciclovir', exact: true })).toBeVisible();

  await searchBox(page).fill('XA8EC5');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('region', { name: 'ICHI results' }).getByRole('link', { name: 'Blood', exact: true }).first().click();
  await expect(page.getByRole('region', { name: 'ICD-11 cross-references' }).getByRole('link', { name: 'XA8EC5 Blood' })).toHaveAttribute('href', '/code/XA8EC5');
});

test('imports an oncology workbook with no network and retains the import after an invalid replacement', async ({ page }) => {
  await openReady(page, '/catalogs');
  const catalog = page.getByRole('region', { name: 'ICD-O-4', exact: true });
  const input = catalog.getByLabel('Import ICD-O-4 file');
  await expect(input).toBeEnabled();
  await page.context().setOffline(true);
  await input.setInputFiles('e2e/data/synthetic-icdo.xlsx');
  await expect(catalog.getByText('Available offline')).toBeVisible();
  await input.setInputFiles({ name: 'invalid.xlsx', mimeType: 'application/zip', buffer: Buffer.from('broken archive') });
  await expect(catalog.getByRole('alert')).toBeVisible();

  await catalog.getByRole('link', { name: 'Search this catalog' }).click();
  await expect(page.getByRole('navigation', { name: 'Search catalog' }).getByRole('link', { name: 'ICD-O-4' })).toHaveAttribute('aria-current', 'page');
  await searchBox(page).fill('synthetic morphology synonym');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('region', { name: 'ICD-O-4 results' }).getByRole('link', { name: 'Synthetic morphology example' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Synthetic morphology example');
  await expect(page.getByRole('link', { name: 'Open ICD-O-4 source' })).toHaveAttribute('href', 'https://tumourclassification.iarc.who.int/icd-o-4/');

  await searchBox(page).fill('09999/0');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('region', { name: 'ICD-O-4 results' }).getByRole('link', { name: 'Synthetic morphology example' })).toBeVisible({ timeout: 4000 });
});

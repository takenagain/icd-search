import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { test, expect, openReady, search, searchBox } from './fixtures';

// The optional ICD-O-4 copy, made from the synthetic workbook. No IARC data is used here.
const workbook = 'e2e/data/synthetic-icdo.xlsx';
const zip = Buffer.from(zipSync({ 'ICD-O-4.xlsx': new Uint8Array(readFileSync(workbook)) }));
const sha256 = createHash('sha256').update(zip).digest('hex');
const offer = { id: 'icdo', release: 'Synthetic site copy', entries: 4, sha256, file: `icdo.${sha256.slice(0, 10)}.zip`, bytes: zip.length };

type Answer = 'ok' | 'missing' | 'corrupt' | 'offline';

/** Control whether the site offers an ICD-O-4 copy, and how it answers the download. */
async function site(page: Page) {
  const control = { offered: true, answer: 'ok' as Answer, requests: 0, hold: Promise.resolve() };
  await page.context().route('**/data/catalogs.json', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.catalogs = json.catalogs.filter((item: { id: string }) => item.id !== 'icdo');
    if (control.offered) json.catalogs.push(offer);
    await route.fulfill({ response, json });
  });
  await page.context().route('**/data/icdo.*.zip', async (route) => {
    control.requests++;
    await control.hold;
    if (control.answer === 'offline') return route.abort('internetdisconnected');
    if (control.answer === 'missing') return route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html>' });
    const body = Buffer.from(zip);
    if (control.answer === 'corrupt') body[100] ^= 0xff;
    await route.fulfill({ contentType: 'application/zip', body });
  });
  return control;
}

const card = (page: Page) => page.getByRole('region', { name: 'ICD-O-4', exact: true });
const filters = (page: Page) => page.getByRole('navigation', { name: 'Search catalog' });
const openCatalogs = (page: Page) => page.getByRole('link', { name: 'Catalogs', exact: true }).click();

async function findsOncology(page: Page) {
  await searchBox(page).fill('synthetic morphology synonym');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await filters(page).getByRole('link', { name: 'All', exact: true }).click();
  await expect(page.getByRole('region', { name: 'ICD-O-4 results' }).getByRole('link', { name: 'Synthetic morphology example' })).toBeVisible();
}

test('the ICD-O-4 release in this build installs by itself', async ({ page, request }) => {
  const { catalogs } = await (await request.get('/data/catalogs.json')).json();
  const release = catalogs.find((item: { id: string }) => item.id === 'icdo');
  test.skip(!release, 'this build has no ICD-O-4 copy');
  await openReady(page, '/catalogs');
  await expect(card(page).getByRole('status')).toHaveText('Available offline · 2,865 entries · 4th edition, 16 July 2026');
});

test('the ICD-O-4 card and entries credit IARC and link to its page', async ({ page }) => {
  await site(page);
  await openReady(page, '/catalogs');
  const source = 'https://tumourclassification.iarc.who.int/icd-o-4/';
  const credit = card(page).locator('.catalog-credit');
  await expect(credit).toContainText('International Agency for Research on Cancer (IARC)');
  await expect(credit.getByRole('link')).toHaveAttribute('href', source);

  await expect(card(page).getByText('Available offline')).toBeVisible();
  await page.goto('/catalog/icdo/morphology-09999%2F0');
  const attribution = page.locator('.catalog-attribution');
  await expect(attribution).toContainText('International Agency for Research on Cancer (IARC)');
  await expect(attribution.getByRole('link', { name: source })).toHaveAttribute('href', source);
});

/** The complete, paged ICD-11 list is shown without a choice of catalog. */
async function defaultsToIcd(page: Page) {
  await search(page, 'asthma');
  await expect(page).toHaveURL(/\/search\?q=asthma$/);
  await expect(filters(page).getByRole('link', { name: 'ICD-11', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.result')).toHaveCount(10);
  await expect(page.locator('.result-group')).toHaveCount(1);
  await page.getByRole('link', { name: 'Page 2', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=asthma&p=2$/);
}

/** The first results of ICD-11 and of each installed catalog are shown without a choice of catalog. */
async function defaultsToAll(page: Page) {
  await search(page, 'synthetic');
  await expect(page).toHaveURL(/\/search\?q=synthetic$/);
  await expect(filters(page).getByRole('link', { name: 'All', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('region', { name: 'ICD-O-4 results' })).toBeVisible();
}

test('ICD-O-4 that installs by itself leaves ICD-11 as the default search', async ({ page }) => {
  const control = await site(page);
  control.offered = false;
  await openReady(page); // a returning profile with ICD-11 only
  control.offered = true;
  await page.goto('/catalogs');
  await expect(card(page).getByText('Available offline')).toBeVisible();
  await defaultsToIcd(page);
  await page.reload();
  await expect(filters(page).getByRole('link', { name: 'ICD-11', exact: true })).toHaveAttribute('aria-current', 'page');

  // Suggestions follow the same default. A catalog is one selection away, and the search box keeps the selection.
  await searchBox(page).fill('synthetic');
  await expect(page.getByRole('option').first()).toBeVisible();
  await expect(page.locator('.suggest-source')).toHaveCount(0);
  await searchBox(page).press('Enter');
  await filters(page).getByRole('link', { name: 'All', exact: true }).click();
  await expect(page).toHaveURL(/source=all$/);
  await expect(page.getByRole('region', { name: 'ICD-O-4 results' })).toBeVisible();
  await searchBox(page).fill('synthetic m');
  await expect(page.locator('.suggest-source', { hasText: 'ICD-O-4' }).first()).toBeVisible();
  await searchBox(page).press('Enter');
  await expect(page).toHaveURL(/source=all$/);
  await filters(page).getByRole('link', { name: 'ICD-O-4', exact: true }).click();
  await expect(page).toHaveURL(/source=icdo$/);
  await expect(page.locator('.result').first()).toBeVisible();
});

test('a profile with another catalog keeps the combined default search', async ({ page }) => {
  const control = await site(page);
  control.offered = false;
  await openReady(page, '/catalogs');
  const icf = page.getByRole('region', { name: 'ICF', exact: true });
  await icf.getByRole('button', { name: 'Download' }).click();
  await expect(icf.getByText('Available offline')).toBeVisible();
  control.offered = true;
  await page.reload();
  await expect(card(page).getByText('Available offline')).toBeVisible();
  await defaultsToAll(page);
});

test('a new profile installs ICD-O-4 by itself, and search works while it downloads', async ({ page }) => {
  const control = await site(page);
  let release = () => {};
  control.hold = new Promise((resolve) => (release = resolve));
  await openReady(page);
  await expect.poll(() => control.requests).toBe(1);
  await search(page, 'asthma');
  await openCatalogs(page);
  await expect(card(page).getByRole('status')).toContainText('Downloading');

  release();
  await expect(card(page).getByText('Available offline')).toContainText('Synthetic site copy');
  await page.reload();
  await findsOncology(page);
  expect(control.requests).toBe(1);
});

test('a returning profile that already has ICD-11 installs ICD-O-4 without downloading ICD-11 again', async ({ page }) => {
  const control = await site(page);
  control.offered = false;
  await openReady(page, '/catalogs');
  await expect(card(page).getByRole('status')).toHaveText('Available to import');
  await expect(card(page).getByRole('button', { name: 'Download' })).toHaveCount(0);

  const shards: string[] = [];
  page.on('request', (request) => { if (/\/data\/shard-/.test(request.url())) shards.push(request.url()); });
  control.offered = true;
  await page.reload();
  await expect(card(page).getByText('Available offline')).toContainText('Synthetic site copy');
  await findsOncology(page);
  expect(shards).toEqual([]);
});

test('an imported ICD-O-4 copy is kept and the site copy is not downloaded', async ({ page }) => {
  const control = await site(page);
  control.offered = false;
  await openReady(page, '/catalogs');
  const input = card(page).getByLabel('Import ICD-O-4 file');
  await expect(input).toBeEnabled();
  await input.setInputFiles(workbook);
  await expect(card(page).getByText('Available offline')).toContainText('4th edition');

  control.offered = true;
  await page.reload();
  await expect(card(page).getByText('Available offline')).toContainText('4th edition');
  await defaultsToAll(page); // the user chose this catalog
  await findsOncology(page);
  expect(control.requests).toBe(0);
});

for (const answer of ['missing', 'corrupt', 'offline'] as const) {
  test(`a ${answer} ICD-O-4 file leaves search working and can be retried`, async ({ page }) => {
    const control = await site(page);
    control.answer = answer;
    await openReady(page);
    await search(page, 'asthma');
    await openCatalogs(page);
    await expect(card(page).getByRole('alert')).toBeVisible();
    await expect(card(page).getByText('Available offline')).toHaveCount(0);

    control.answer = 'ok';
    if (answer === 'offline') await page.reload(); // the next visit retries by itself
    else await card(page).getByRole('button', { name: 'Download' }).click();
    await expect(card(page).getByText('Available offline')).toBeVisible();
    await findsOncology(page);
  });
}

test('ICD-O-4 stays removed until the user downloads it again', async ({ page }) => {
  const control = await site(page);
  await openReady(page, '/catalogs');
  await card(page).getByRole('button', { name: 'Remove' }).click();
  await expect(card(page).getByRole('status')).toHaveText('Available to download');
  await page.reload();
  await expect(card(page).getByRole('status')).toHaveText('Available to download');
  expect(control.requests).toBe(1);

  await card(page).getByRole('button', { name: 'Download' }).click();
  await expect(card(page).getByText('Available offline')).toBeVisible();
  await defaultsToAll(page); // the user chose this catalog
});

test('a shared ICD-O-4 link opens on a new profile once the data is installed', async ({ page }) => {
  await site(page);
  await openReady(page, '/catalog/icdo/morphology-09999%2F0');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Synthetic morphology example');
});

// ---- Two tabs share one IndexedDB, but each has its own worker and queue ----

const openTab = async (page: Page) => {
  const other = await page.context().newPage();
  await openReady(other, '/catalogs');
  await expect(card(other).getByLabel('Import ICD-O-4 file')).toBeEnabled();
  return other;
};

async function importCopy(page: Page) {
  await card(page).getByLabel('Import ICD-O-4 file').setInputFiles(workbook);
  await expect(card(page).getByText('Available offline')).toContainText('4th edition');
}

async function removeCopy(page: Page) {
  await card(page).getByRole('button', { name: 'Remove' }).click();
  await expect(card(page).getByRole('status')).toHaveText('Available to download');
}

for (const action of ['an import', 'a removal'] as const) {
  test(`${action} in another tab wins when it lands just before the automatic install is written`, async ({ page }) => {
    const control = await site(page);
    control.offered = false;
    await openReady(page, '/catalogs'); // stores ICD-11, so the next load writes to the meta store only for ICD-O-4
    const other = await openTab(page);

    // Stop this tab's worker at the moment it opens the transaction that writes the catalog.
    let resume = () => {};
    const resumed = new Promise<void>((resolve) => (resume = resolve));
    let paused = false;
    await page.route('**/__pause', async (route) => {
      paused = true;
      await resumed;
      await route.fulfill({ body: '' });
    });
    await page.route('**/assets/engine.worker-*.js', async (route) => {
      const response = await route.fetch();
      const pause = `{const open=IDBDatabase.prototype.transaction;let once=true;IDBDatabase.prototype.transaction=function(stores,mode,...rest){
        if(once&&mode==='readwrite'){once=false;const x=new XMLHttpRequest();x.open('GET','/__pause',false);x.send();}
        return open.call(this,stores,mode,...rest);};}\n`;
      await route.fulfill({ response, body: pause + (await response.text()) });
    });
    control.offered = true;
    await page.reload();
    await expect.poll(() => paused).toBe(true);

    await importCopy(other);
    if (action === 'a removal') await removeCopy(other);
    resume();

    if (action === 'an import') {
      await expect(card(page).getByText('Available offline')).toContainText('4th edition');
    } else {
      await expect(card(page).getByRole('status')).toHaveText('Available to download');
    }
    await other.reload();
    await expect(card(other).getByRole('status')).toContainText(action === 'an import' ? '4th edition' : 'Available to download');
  });
}

test('a removal in another tab also wins over a download the user requested earlier', async ({ page }) => {
  const control = await site(page);
  await openReady(page, '/catalogs');
  await removeCopy(page);
  const other = await openTab(page);
  let release = () => {};
  control.hold = new Promise((resolve) => (release = resolve));
  await card(page).getByRole('button', { name: 'Download' }).click();
  await expect.poll(() => control.requests).toBe(2);

  await importCopy(other);
  await removeCopy(other);
  release();
  await expect(card(page).getByRole('status')).toHaveText('Available to download');
});

test('a download that is pending when local data is cleared does not store the catalog again', async ({ page }) => {
  const control = await site(page);
  let release = () => {};
  control.hold = new Promise((resolve) => (release = resolve));
  const script = page.waitForRequest(/\/assets\/engine\.worker-.*\.js$/);
  await page.goto('/');
  const url = new URL((await script).url()).pathname;
  await page.goto('/health'); // same origin, without the app: only the worker below uses the database

  // Clearing in the app reloads the page, which ends the worker. Keep the worker, so that the old download can finish.
  await page.evaluate((path) => {
    const worker = new Worker(path, { type: 'module' });
    const waiting = new Map<number, (reply: unknown) => void>();
    worker.onmessage = (event) => waiting.get(event.data.id)?.(event.data);
    let id = 0;
    const call = (method: string, ...args: unknown[]) =>
      new Promise((resolve) => { waiting.set(++id, resolve); worker.postMessage({ id, method, args }); });
    Object.assign(window, { call, install: call('installOncology', false) });
  }, url);
  await expect.poll(() => control.requests).toBeGreaterThan(0);
  const cleared = await page.evaluate(() => (window as any).call('clear'));
  expect(cleared).toMatchObject({ ok: true });
  release();
  expect(await page.evaluate(() => (window as any).install)).toMatchObject({ ok: false });
  expect(await page.evaluate(() => (window as any).call('catalogVersions'))).toMatchObject({ ok: true, result: [] });
});

import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';
import { readRuntimeEvidenceBoundary } from './scripts/runtime-evidence-producer.mjs';

const mode = process.env.E2E_MODE;
const local = mode === 'local-acceptance';
const hostedDiagnostic = mode === 'hosted-diagnostic';
if (!local && !hostedDiagnostic) throw new Error(`Unsupported E2E_MODE: ${mode}`);
const phase = local ? readRuntimeEvidenceBoundary('Playwright configuration').lifecycle.phase : undefined;

const baseURL = local
  ? 'https://icdex-ui.localhost:18443'
  : process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';
if (hostedDiagnostic && !/^http:\/\/127\.0\.0\.1:(4173|8080)$/.test(baseURL)) {
  throw new Error('Hosted diagnostics may target only their loopback static-site or container server');
}
const outputDir = local
  ? process.env.E2E_OUTPUT_DIR
  : resolve(process.env.E2E_OUTPUT_DIR ?? 'test-results/hosted-diagnostics');
if (local && !outputDir) throw new Error('Run `npm run test:e2e` to create private per-run output and check the shared lease');
const artifactRoot = outputDir ?? resolve('test-results/hosted-diagnostics');
const htmlReportDir = process.env.E2E_HTML_REPORT_DIR ?? resolve('playwright-report');

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: true,
  workers: local ? 1 : 2,
  retries: 0,
  outputDir: artifactRoot,
  reporter: local
    ? [['list'], [resolve('e2e/local-acceptance-reporter.mjs')]]
    : [['list'], ['html', { outputFolder: htmlReportDir, open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure' },
  // After a restart, the retained profile must be checked before any case clears it. If that fails, nothing else runs.
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /(mobile|screenshots|retained-\w+)\.spec\.ts/, dependencies: phase === 'restart-verified' ? ['retained-reopen'] : [] },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/, dependencies: phase === 'restart-verified' ? ['retained-reopen'] : [] },
    { name: 'retained-seed', use: { ...devices['Desktop Chrome'] }, testMatch: /retained-seed\.spec\.ts/, dependencies: phase === 'baseline' ? ['desktop', 'mobile'] : [] },
    { name: 'retained-reopen', use: { ...devices['Desktop Chrome'] }, testMatch: /retained-reopen\.spec\.ts/ },
    { name: 'screenshots', use: { ...devices['Desktop Chrome'], viewport: { width: 1180, height: 760 } }, testMatch: /screenshots\.spec\.ts/ },
  ],
  // A managed server is allowed only for the separately named hosted diagnostic job.
  // The local acceptance mode always attaches to the retained HTTPS candidate lane.
  webServer: hostedDiagnostic && !process.env.E2E_BASE_URL ? {
    command: 'node scripts/serve.mjs --port 4173',
    url: 'http://127.0.0.1:4173/health',
    reuseExistingServer: !process.env.CI,
    timeout: 20_000,
  } : undefined,
});

import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { userInfo } from 'node:os';
import { realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPrivateDirectory } from './local-acceptance-custody.mjs';

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function fail(message) {
  console.error(`screenshot diagnostic: BLOCKED: ${message}`);
  process.exit(2);
}

const accountHome = realpathSync(userInfo().homedir);
let home = accountHome;
if (process.env.HOME) {
  try { home = realpathSync(process.env.HOME); } catch { fail('HOME does not resolve to the current account home'); }
}
const baseURL = 'http://127.0.0.1:4173';
const outputRoot = join(home, '.local/share/icd-search/ui-runs');
const uid = process.getuid?.();
const cleanPath = '/usr/local/bin:/usr/bin:/bin';

if (process.platform !== 'linux' || typeof uid !== 'number') fail('owner-only screenshot artifacts require the Linux runner');
process.umask(0o077);
if (home !== accountHome) fail('HOME cannot redirect screenshot artifacts away from the current account home');
if (process.env.E2E_MODE !== 'hosted-diagnostic' || process.env.E2E_BASE_URL !== baseURL) fail('the named screenshot command must use hosted-diagnostic mode at http://127.0.0.1:4173');
const forbidden = Object.keys(process.env).filter((key) => {
  if (key === 'E2E_MODE' || key === 'E2E_BASE_URL') return false;
  return /^(E2E_|PW_|PLAYWRIGHT_)/.test(key)
    || /^(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|http_proxy|https_proxy|all_proxy|no_proxy|NODE_OPTIONS|NODE_TLS_REJECT_UNAUTHORIZED|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|CHROMIUM_PATH|PUPPETEER_EXECUTABLE_PATH|LOCAL_HOST_LEASE_LOCKED|SELFHOSTED_K8S_HOME|ICDEX_UI_RECEIPT)$/.test(key);
});
if (forbidden.length) fail(`environment overrides are not accepted: ${forbidden.sort().join(', ')}`);
if (realpathSync(webDir) !== join(realpathSync(resolve(webDir, '..')), 'web')) fail('web source path is not canonical');

const runId = `screenshots-${randomUUID()}`;
const runDir = join(outputRoot, runId);
const tempDir = join(runDir, 'tmp');
try {
  createPrivateDirectory(outputRoot, { trustedRoot: home, label: 'screenshot output parent', privateDirectories: [outputRoot] });
  createPrivateDirectory(runDir, { trustedRoot: home, label: 'screenshot run directory', privateDirectories: [outputRoot, runDir] });
  createPrivateDirectory(tempDir, { trustedRoot: home, label: 'screenshot temporary directory', privateDirectories: [outputRoot, runDir, tempDir] });
} catch (error) {
  fail(`private screenshot output is unavailable or unsafe (${error.message})`);
}

const artifactDir = join(runDir, 'artifacts');
try {
  createPrivateDirectory(artifactDir, { trustedRoot: home, label: 'screenshot artifact directory', privateDirectories: [outputRoot, runDir, artifactDir] });
} catch (error) {
  fail(`private screenshot artifact directory is unavailable or unsafe (${error.message})`);
}
const childEnv = {
  PATH: cleanPath,
  HOME: home,
  LANG: 'C.UTF-8',
  LC_ALL: 'C.UTF-8',
  TMPDIR: tempDir,
  E2E_MODE: 'hosted-diagnostic',
  E2E_BASE_URL: baseURL,
  E2E_OUTPUT_DIR: artifactDir,
  E2E_HTML_REPORT_DIR: join(runDir, 'playwright-report'),
};
const cli = join(webDir, 'node_modules/playwright/cli.js');
console.log(`screenshot diagnostic artifacts: ${runDir}`);
const result = spawnSync(process.execPath, [cli, 'test', '--config=playwright.config.ts', '--project=screenshots'], {
  cwd: webDir,
  stdio: 'inherit',
  env: childEnv,
});
process.exit(result.status ?? 1);

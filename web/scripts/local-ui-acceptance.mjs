import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(webDir, '..');
const home = resolve(homedir());
const rawStateRoot = process.env.SELFHOSTED_K8S_HOME ?? join(home, '.local/share/selfhosted-k8s');
const stateRoot = resolve(rawStateRoot);
const receiptPath = resolve(process.env.ICDEX_UI_RECEIPT ?? join(stateRoot, 'evidence/icdex-ui-active.json'));
const outputRoot = join(home, '.local/share/icd-search/ui-runs');
const baseURL = 'https://icdex-ui.localhost:18443';
const playwrightCli = join(webDir, 'node_modules/.bin/playwright');

function fail(message) {
  console.error(`local UI acceptance: BLOCKED: ${message}`);
  process.exit(2);
}

function runGit(args) {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) fail(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function assertPrivateOwned(path, expectedMode, label) {
  const st = lstatSync(path);
  if (st.isSymbolicLink() || !st.isFile() && !st.isDirectory()) fail(`${label} must be a regular file/directory, not a symlink`);
  if (st.uid !== process.getuid()) fail(`${label} is not owned by uid ${process.getuid()}`);
  if ((st.mode & 0o777) !== expectedMode) fail(`${label} mode must be ${expectedMode.toString(8)}`);
}

function below(base, candidate) {
  const rel = relative(base, candidate);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

if (process.platform !== 'linux' || typeof process.getuid !== 'function') fail('owner-only local receipts require the Linux shared runner');
if (!existsSync(playwrightCli)) fail('Playwright is not installed; run `cd web && npm ci` before requesting a browser lease');
if (process.env.LOCAL_HOST_LEASE_LOCKED !== '1') fail('run through the shared platform browser lease wrapper (`scripts/local/lease browser -- ...`)');
if (!isAbsolute(rawStateRoot) || !below(home, stateRoot)) fail('shared state root must be an absolute path under the current user home');
if (process.env.E2E_BASE_URL && process.env.E2E_BASE_URL !== baseURL) fail(`candidate URL is fixed at ${baseURL}`);
if (runGit(['status', '--porcelain']).length) fail('source checkout is dirty; build and receipt must describe a clean commit');
const sourceSha = runGit(['rev-parse', 'HEAD']);
const sourceTree = runGit(['rev-parse', 'HEAD^{tree}']);

const resolvedState = resolve(stateRoot);
const resolvedReceipt = resolve(receiptPath);
if (!below(resolvedState, resolvedReceipt) || !resolvedReceipt.startsWith(`${resolvedState}${sep}`)) {
  fail('runtime receipt must live under the private shared state root');
}
try {
  assertPrivateOwned(resolvedState, 0o700, 'shared state root');
  assertPrivateOwned(dirname(resolvedReceipt), 0o700, 'receipt directory');
  assertPrivateOwned(resolvedReceipt, 0o600, 'runtime receipt');
} catch (error) {
  fail(`runtime receipt unavailable or unsafe (${error.message})`);
}

let receipt;
try {
  receipt = JSON.parse(readFileSync(resolvedReceipt, 'utf8'));
} catch (error) {
  fail(`cannot read runtime receipt (${error.message})`);
}
const lease = receipt.lease;
const runId = lease?.run_id;
if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(runId ?? '')) fail('receipt has no safe per-run lease id');
if (receipt.schema !== 1 || receipt.app !== 'icd-search' || receipt.lane !== 'ui') fail('receipt is not schema 1 for the icd-search UI lane');
if (receipt.namespace !== 'icdex-ui' || receipt.base_url !== baseURL) fail('receipt has the wrong namespace or browser URL');
if (receipt.source_sha !== sourceSha || receipt.source_tree_sha !== sourceTree) fail('receipt source SHA/tree does not match the clean checkout');
if (receipt.image_source_sha !== sourceSha || receipt.image_source_tree_sha !== sourceTree) fail('image provenance does not match the clean checkout');
if (!/^sha256:[0-9a-f]{64}$/.test(receipt.image_manifest_digest ?? '') || !/^sha256:[0-9a-f]{64}$/.test(receipt.image_config_digest ?? '') || receipt.deployed_config_digest !== receipt.image_config_digest) {
  fail('image manifest/config receipt is absent or the deployed pod config digest does not match the built candidate');
}
if (typeof receipt.image_ref !== 'string' || !receipt.image_ref.includes('icd-search')) fail('receipt does not identify the Icdex app image');
if (receipt.dataset_source_sha256 !== sha256(join(repo, 'data/icd11-mms-2026-01/dataset.json'))) fail('bundled ICD dataset identity differs from the receipt');
if (receipt.catalog_source_sha256 !== sha256(join(repo, 'data/catalogs/catalogs.json'))) fail('catalog index identity differs from the receipt');
const catalogIndex = JSON.parse(readFileSync(join(repo, 'data/catalogs/catalogs.json'), 'utf8'));
const catalogContents = catalogIndex.map(({ id, sha256: expected }) => {
  const actual = sha256(join(repo, `data/catalogs/${id}.ndjson`));
  if (actual !== expected) fail(`bundled catalog ${id} differs from its source checksum`);
  return `${id} ${actual}\n`;
}).join('');
const catalogDataSha = createHash('sha256').update(catalogContents).digest('hex');
if (receipt.catalog_data_sha256 !== catalogDataSha) fail('bundled catalog content identity differs from the receipt');
if (!lease || lease.owner_uid !== process.getuid() || lease.run_id !== runId || lease.released !== false) fail('browser lease owner, run id, or active state is invalid');
if (typeof lease.id !== 'string' || !lease.id) fail('browser lease id is missing');
if (!Number.isFinite(Date.parse(lease.expires_at)) || Date.parse(lease.expires_at) <= Date.now()) fail('browser lease is expired or has no valid expiry');
const hostLeasePath = join(stateRoot, 'state/host-heavy.json');
const laneLeasePath = resolve(lease.file ?? '');
let hostLease;
try {
  assertPrivateOwned(hostLeasePath, 0o600, 'shared host browser lease');
  hostLease = JSON.parse(readFileSync(hostLeasePath, 'utf8'));
  if (hostLease.class !== 'browser' || !Number.isInteger(hostLease.pid)) fail('shared host lock is not a browser lease');
  process.kill(hostLease.pid, 0);
  if (!below(join(stateRoot, 'leases'), laneLeasePath) || !laneLeasePath.startsWith(`${join(stateRoot, 'leases')}${sep}`)) fail('lane lease must be an owner-only file below shared state/leases');
  assertPrivateOwned(join(stateRoot, 'leases'), 0o700, 'shared lane lease directory');
  assertPrivateOwned(laneLeasePath, 0o600, 'shared lane lease file');
  const laneLease = JSON.parse(readFileSync(laneLeasePath, 'utf8'));
  if (laneLease.id !== lease.id || laneLease.run_id !== runId || laneLease.app !== 'icd-search' || laneLease.lane !== 'ui') fail('live shared lane lease does not match the candidate receipt');
  if (laneLease.owner_uid !== process.getuid() || laneLease.released !== false || !Number.isFinite(Date.parse(laneLease.expires_at)) || Date.parse(laneLease.expires_at) <= Date.now()) fail('live shared lane lease is released, foreign-owned, or expired');
} catch (error) {
  fail(`shared browser/lane lease is not verifiable (${error.message})`);
}
if (process.env.E2E_RUN_ID && process.env.E2E_RUN_ID !== runId) fail('requested run id does not match the shared browser lease');

try {
  mkdirSync(outputRoot, { recursive: true, mode: 0o700 });
  assertPrivateOwned(outputRoot, 0o700, 'per-run output parent');
  const outputDir = join(outputRoot, runId);
  mkdirSync(outputDir, { mode: 0o700 });
  assertPrivateOwned(outputDir, 0o700, 'per-run output directory');
  const playwrightOutputDir = join(outputDir, 'playwright-output');
  mkdirSync(playwrightOutputDir, { mode: 0o700 });
  assertPrivateOwned(playwrightOutputDir, 0o700, 'Playwright output directory');
  const metadata = {
    schema: 1,
    run_id: runId,
    receipt_path: resolvedReceipt,
    receipt_sha256: sha256(resolvedReceipt),
    source_sha: sourceSha,
    source_tree_sha: sourceTree,
    image_ref: receipt.image_ref,
    image_manifest_digest: receipt.image_manifest_digest,
    image_config_digest: receipt.image_config_digest,
    dataset_source_sha256: receipt.dataset_source_sha256,
    catalog_source_sha256: receipt.catalog_source_sha256,
    catalog_data_sha256: receipt.catalog_data_sha256,
    namespace: receipt.namespace,
    base_url: baseURL,
    lease_id: lease.id,
    lease_expires_at: lease.expires_at,
    lease_file: laneLeasePath,
    host_lease_file: hostLeasePath,
    host_lease_pid: hostLease.pid,
  };
  writeFileSync(join(outputDir, 'candidate.json'), `${JSON.stringify(metadata, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  process.env.E2E_MODE = 'local-acceptance';
  process.env.E2E_BASE_URL = baseURL;
  process.env.E2E_OUTPUT_DIR = playwrightOutputDir;
  process.env.E2E_RESULTS_FILE = join(outputDir, 'results.json');
  process.env.E2E_CANDIDATE_FILE = join(outputDir, 'candidate.json');
  process.env.E2E_LEASE_FILE = laneLeasePath;
  process.env.E2E_LEASE_ID = lease.id;
  process.env.E2E_RUN_ID = runId;
  console.log(`local UI acceptance: run=${runId} source=${sourceSha} image=${receipt.image_manifest_digest} url=${baseURL}`);
  const result = spawnSync(playwrightCli, ['test', '--project=desktop', '--project=mobile'], {
    cwd: webDir,
    stdio: 'inherit',
    env: process.env,
  });
  process.exit(result.status ?? 1);
} catch (error) {
  fail(`cannot prepare owner-only run output (${error.message})`);
}

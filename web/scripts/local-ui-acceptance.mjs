import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, chmodSync, readdirSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRuntimeEvidenceBoundary } from './runtime-evidence-producer.mjs';
import { acceptancePlan } from './acceptance-plan.mjs';
import { createPrivateDirectory, openPrivateFile, verifyOpenFile, closePrivateFile } from './local-acceptance-custody.mjs';

/** @typedef {{ head: string, tree: string }} SourceRevision */
/** @typedef {{ archivePath: string, archiveSha256: string, snapshotDir: string, snapshotDeps: string, dependencySha256: string, snapshotSha256: string }} Snapshot */
/** @typedef {{ runDir: string, tempDir: string, outputDir: string }} RunOutput */

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(webDir, '..');
const accountHome = realpathSync(userInfo().homedir);
if (process.env.HOME) {
  try {
    if (realpathSync(process.env.HOME) !== accountHome) fail('HOME cannot redirect private acceptance evidence away from the current account home');
  } catch {
    fail('HOME does not resolve to the current account home');
  }
}
const home = accountHome;
const outputRoot = join(home, '.local/share/icd-search/ui-runs');
const baseURL = 'https://icdex-ui.localhost:18443';
const playwrightConfig = 'playwright.config.ts';
const uid = process.getuid?.();
const cleanPath = '/usr/local/bin:/usr/bin:/bin';
const gitEnv = {
  PATH: cleanPath,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_ATTR_NOSYSTEM: '1',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_COUNT: '11',
  GIT_CONFIG_KEY_0: 'core.attributesFile',
  GIT_CONFIG_VALUE_0: '/dev/null',
  GIT_CONFIG_KEY_1: 'core.excludesFile',
  GIT_CONFIG_VALUE_1: '/dev/null',
  GIT_CONFIG_KEY_2: 'core.filemode',
  GIT_CONFIG_VALUE_2: 'true',
  GIT_CONFIG_KEY_3: 'core.ignorecase',
  GIT_CONFIG_VALUE_3: 'false',
  GIT_CONFIG_KEY_4: 'core.fsmonitor',
  GIT_CONFIG_VALUE_4: 'false',
  GIT_CONFIG_KEY_5: 'core.untrackedCache',
  GIT_CONFIG_VALUE_5: 'false',
  GIT_CONFIG_KEY_6: 'core.symlinks',
  GIT_CONFIG_VALUE_6: 'true',
  GIT_CONFIG_KEY_7: 'core.autocrlf',
  GIT_CONFIG_VALUE_7: 'false',
  GIT_CONFIG_KEY_8: 'core.trustctime',
  GIT_CONFIG_VALUE_8: 'true',
  GIT_CONFIG_KEY_9: 'core.checkStat',
  GIT_CONFIG_VALUE_9: 'default',
  GIT_CONFIG_KEY_10: 'core.ignorestat',
  GIT_CONFIG_VALUE_10: 'false',
};

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(`local UI acceptance: BLOCKED: ${message}`);
  process.exit(2);
}

/** @param {unknown} error @returns {error is NodeJS.ErrnoException} */
function isNodeError(error) {
  return error instanceof Error && 'code' in error;
}

/** @param {Buffer} bytes */
function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function rejectOverrides() {
  if (process.env.E2E_MODE !== 'local-acceptance') fail('named local acceptance must set E2E_MODE=local-acceptance');
  const forbidden = Object.keys(process.env).filter((key) => {
    if (key === 'E2E_MODE') return false;
    return /^(E2E_|PW_|PLAYWRIGHT_)/.test(key)
      || /^(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|http_proxy|https_proxy|all_proxy|no_proxy|NODE_OPTIONS|NODE_TLS_REJECT_UNAUTHORIZED|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|CHROMIUM_PATH|PUPPETEER_EXECUTABLE_PATH|LOCAL_HOST_LEASE_LOCKED|SELFHOSTED_K8S_HOME|ICDEX_UI_RECEIPT)$/.test(key);
  });
  if (forbidden.length) fail(`environment overrides are not accepted by local browser acceptance: ${forbidden.sort().join(', ')}`);
}

/** @param {string[]} args */
function runGit(args) {
  const result = spawnSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8', env: gitEnv });
  if (result.status !== 0) fail(`controlled git ${args.join(' ')} failed: ${(result.stderr ?? '').trim()}`);
  return result.stdout ?? '';
}

/** @param {string} gitDir */
function rejectLocalGitRules(gitDir) {
  const infoDir = join(gitDir, 'info');
  let info;
  try { info = lstatSync(infoDir); } catch (error) { if (isNodeError(error) && error.code === 'ENOENT') return; throw error; }
  if (info.isSymbolicLink() || !info.isDirectory()) fail('repository-local Git info directory must be a real directory');
  for (const name of ['attributes', 'exclude']) {
    const path = join(infoDir, name);
    let st;
    try { st = lstatSync(path); } catch (error) { if (isNodeError(error) && error.code === 'ENOENT') continue; throw error; }
    if (st.isSymbolicLink() || !st.isFile()) fail(`repository-local info/${name} must be a regular file`);
    const contents = readFileSync(path, 'utf8');
    if (contents.split(/\r?\n/).some((line) => line.length > 0 && !line.startsWith('#'))) {
      fail(`repository-local info/${name} contains unreviewed rules`);
    }
  }
}

/** @param {string} head */
function verifyTrackedWorktreeContents(head) {
  const treeEntries = runGit(['ls-tree', '-rz', '--full-tree', head]).split('\0').filter(Boolean);
  const indexEntries = runGit(['ls-files', '--stage', '-z']).split('\0').filter(Boolean);
  /** @type {Map<string, { mode: string, oid: string }>} */
  const tree = new Map();
  for (const entry of treeEntries) {
    const tab = entry.indexOf('\t');
    const match = tab < 0 ? null : entry.slice(0, tab).match(/^(\d{6}) (blob|commit) ([0-9a-f]+)$/);
    if (!match) fail('reviewed HEAD contains an unsupported Git tree entry');
    const path = entry.slice(tab + 1);
    if (tree.has(path)) fail('reviewed HEAD contains a duplicate tracked path');
    tree.set(path, { mode: match[1], oid: match[3] });
  }
  /** @type {Map<string, { mode: string, oid: string }>} */
  const index = new Map();
  for (const entry of indexEntries) {
    const tab = entry.indexOf('\t');
    const match = tab < 0 ? null : entry.slice(0, tab).match(/^(\d{6}) ([0-9a-f]+) (\d)$/);
    if (!match || match[3] !== '0') fail('Git index contains an unmerged or unsupported entry');
    const path = entry.slice(tab + 1);
    if (index.has(path)) fail('Git index contains a duplicate tracked path');
    index.set(path, { mode: match[1], oid: match[2] });
  }
  if (tree.size !== index.size) fail('Git index inventory differs from reviewed HEAD');
  const objectFormat = runGit(['rev-parse', '--show-object-format']).trim();
  if (objectFormat !== 'sha1' && objectFormat !== 'sha256') fail(`unsupported Git object format: ${objectFormat}`);
  for (const [path, expected] of tree) {
    const staged = index.get(path);
    if (!staged || staged.mode !== expected.mode || staged.oid !== expected.oid) fail('Git index differs from reviewed HEAD');

    const worktreePath = resolve(repo, path);
    const pathFromRepo = relative(repo, worktreePath);
    if (!pathFromRepo || pathFromRepo === '..' || pathFromRepo.startsWith(`..${sep}`) || isAbsolute(pathFromRepo)) {
      fail('tracked Git path resolves outside the reviewed source repository');
    }
    const parentPath = dirname(worktreePath);
    try {
      if (realpathSync(parentPath) !== parentPath) fail(`tracked path has a non-canonical parent: ${path}`);
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') fail(`tracked path parent is missing from the worktree: ${path}`);
      throw error;
    }
    let st;
    try { st = lstatSync(worktreePath); } catch (error) { if (isNodeError(error) && error.code === 'ENOENT') fail(`tracked path is missing from the worktree: ${path}`); throw error; }

    /** @type {Buffer} */
    let bytes;
    if (expected.mode === '100644' || expected.mode === '100755') {
      if (!st.isFile()) fail(`tracked regular file changed type in the worktree: ${path}`);
      if (((st.mode & 0o111) !== 0) !== (expected.mode === '100755')) fail(`tracked executable mode changed in the worktree: ${path}`);
      bytes = readFileSync(worktreePath);
    } else if (expected.mode === '120000') {
      if (!st.isSymbolicLink()) fail(`tracked symbolic link changed type in the worktree: ${path}`);
      const target = readlinkSync(worktreePath, { encoding: 'buffer' });
      bytes = Buffer.isBuffer(target) ? target : Buffer.from(target);
    } else {
      fail(`reviewed source contains an unsupported Git mode ${expected.mode}: ${path}`);
    }

    // Git's stat cache can miss same-size edits whose restored mtime and ctime share a second.
    const actual = createHash(objectFormat).update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (actual !== expected.oid) fail(`tracked file content differs from reviewed HEAD: ${path}`);
  }
}

function assertCleanReviewedTree() {
  if (realpathSync(repo) !== repo) fail('source repository path is not canonical');
  const gitTop = runGit(['rev-parse', '--show-toplevel']).trim();
  if (realpathSync(gitTop) !== repo) fail('controlled Git worktree does not resolve to the reviewed source repository');
  const gitDir = realpathSync(runGit(['rev-parse', '--absolute-git-dir']).trim());
  const commonDirText = runGit(['rev-parse', '--git-common-dir']).trim();
  const commonGitDir = realpathSync(isAbsolute(commonDirText) ? commonDirText : resolve(repo, commonDirText));
  rejectLocalGitRules(gitDir);
  if (commonGitDir !== gitDir) rejectLocalGitRules(commonGitDir);
  if (runGit(['for-each-ref', '--format=%(refname)', 'refs/replace/']).trim()) fail('Git replacement refs are not accepted for the reviewed source');
  const head = runGit(['rev-parse', '--verify', 'HEAD^{commit}']).trim();
  const tree = runGit(['rev-parse', '--verify', 'HEAD^{tree}']).trim();
  const status = runGit(['status', '--porcelain=v1', '--untracked-files=all', '--ignored=no', '--no-renames']);
  if (status.length) fail('source checkout or explicit untracked-file inventory is dirty');
  const flags = runGit(['ls-files', '-v', '-z']).split('\0').filter(Boolean);
  if (flags.some((line) => /^[a-zS] /.test(line))) fail('Git index contains assume-unchanged or skip-worktree entries');
  verifyTrackedWorktreeContents(head);
  return { head, tree };
}

/** @param {string} path */
function makeReadOnly(path) {
  const st = lstatSync(path);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    for (const child of readdirSync(path)) makeReadOnly(join(path, child));
    chmodSync(path, st.mode & 0o555);
  } else if (st.isFile()) {
    chmodSync(path, st.mode & 0o555);
  }
}

/** @param {string} root */
function dependencyTreeSha256(root) {
  const digest = createHash('sha256');
  /** @param {string} path */
  function visit(path) {
    const st = lstatSync(path);
    const name = relative(root, path) || '.';
    if (st.isSymbolicLink()) {
      const target = readlinkSync(path);
      const resolvedTarget = resolve(dirname(path), target);
      const targetRel = relative(root, resolvedTarget);
      if (isAbsolute(target) || targetRel === '..' || targetRel.startsWith(`..${sep}`) || isAbsolute(targetRel)) fail(`installed dependency symlink escapes its immutable tree: ${name}`);
      digest.update(`L\0${name}\0${target}\0`);
    } else if (st.isDirectory()) {
      digest.update(`D\0${name}\0`);
      for (const child of readdirSync(path).sort()) visit(join(path, child));
    } else if (st.isFile()) {
      digest.update(`F\0${name}\0${st.mode & 0o111}\0`);
      digest.update(readFileSync(path));
      digest.update('\0');
    } else {
      fail(`installed dependency tree contains a special file: ${name}`);
    }
  }
  visit(root);
  return digest.digest('hex');
}

/** @param {string} runDir @param {SourceRevision} source @returns {Snapshot} */
function makeSnapshot(runDir, source) {
  const archivePath = join(runDir, 'reviewed-source.tar');
  const archived = spawnSync('/usr/bin/git', ['archive', '--format=tar', '--output', archivePath, source.head], { cwd: repo, env: gitEnv, encoding: 'utf8' });
  if (archived.status !== 0) fail(`could not create reviewed source archive (${archived.stderr.trim()})`);
  chmodSync(archivePath, 0o600);
  const archiveBytes = readFileSync(archivePath);
  const archiveSha256 = hash(archiveBytes);
  const snapshotDir = join(runDir, 'reviewed-source');
  mkdirSync(snapshotDir, { mode: 0o700 });
  const unpacked = spawnSync('/usr/bin/tar', ['-xf', archivePath, '-C', snapshotDir], { cwd: runDir, env: { PATH: cleanPath, HOME: home }, encoding: 'utf8' });
  if (unpacked.status !== 0) fail(`could not unpack reviewed source archive (${unpacked.stderr.trim()})`);
  const sourceDeps = join(webDir, 'node_modules');
  const depsStat = lstatSync(sourceDeps);
  if (depsStat.isSymbolicLink() || !depsStat.isDirectory() || depsStat.uid !== uid || (depsStat.mode & 0o022) !== 0) fail('installed Playwright dependency tree is unsafe or missing');
  const snapshotDeps = join(snapshotDir, 'web/node_modules');
  cpSync(sourceDeps, snapshotDeps, { recursive: true, dereference: false, verbatimSymlinks: true, errorOnExist: true, preserveTimestamps: true });
  const dependencySha256 = dependencyTreeSha256(snapshotDeps);
  makeReadOnly(snapshotDir);
  const snapshotSha256 = dependencyTreeSha256(snapshotDir);
  return { archivePath, archiveSha256, snapshotDir, snapshotDeps, dependencySha256, snapshotSha256 };
}

/** @param {string} runId @returns {RunOutput} */
function createRunOutput(runId) {
  createPrivateDirectory(outputRoot, { trustedRoot: home, label: 'per-run output parent', privateDirectories: [outputRoot] });
  const runDir = join(outputRoot, runId);
  createPrivateDirectory(runDir, { trustedRoot: home, label: 'per-run output directory', privateDirectories: [outputRoot, runDir] });
  const tempDir = join(runDir, 'tmp');
  const outputDir = join(runDir, 'playwright-output');
  createPrivateDirectory(tempDir, { trustedRoot: home, label: 'private browser temporary directory', privateDirectories: [outputRoot, runDir, tempDir] });
  createPrivateDirectory(outputDir, { trustedRoot: home, label: 'Playwright output directory', privateDirectories: [outputRoot, runDir, outputDir] });
  return { runDir, tempDir, outputDir };
}

if (process.platform !== 'linux' || typeof uid !== 'number') fail('owner-only local acceptance requires the Linux shared runner');
process.umask(0o077);
if (realpathSync(repo) !== repo) fail('source repository path is not canonical');
rejectOverrides();
const source = assertCleanReviewedTree();
if (!existsSync(join(webDir, 'node_modules/.bin/playwright'))) fail('Playwright is not installed; install dependencies before requesting a browser lease');

let allocationAtStart = "";
/** @type {string[]} */
let projects = [];
// Native admission requires a Home allocation bound into the actual held lease.
try {
  const admission = readRuntimeEvidenceBoundary('preflight');
  allocationAtStart = JSON.stringify(admission);
  projects = acceptancePlan(admission.lifecycle.phase).projects;
  if (admission.source.commit !== source.head || admission.source.tree !== source.tree) throw new Error('Home allocation differs from reviewed source');
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

const artifactId = `ui-${randomUUID()}`;
let output;
try {
  output = createRunOutput(artifactId);
} catch (error) {
  fail(`private run output is unavailable or unsafe (${error instanceof Error ? error.message : String(error)})`);
}
const sourceCandidate = makeSnapshot(output.runDir, source);
const candidatePath = join(output.runDir, 'candidate.json');
const resultsPath = join(output.runDir, 'results.json');
const candidate = {
  schema: 1,
  acceptance: 'local-full-ui',
  artifact_id: artifactId,
  allocation_sha256: hash(Buffer.from(allocationAtStart)),
  source_sha: source.head,
  source_tree_sha: source.tree,
  reviewed_archive_sha256: sourceCandidate.archiveSha256,
  playwright_dependency_tree_sha256: sourceCandidate.dependencySha256,
  reviewed_snapshot_sha256: sourceCandidate.snapshotSha256,
  reviewed_harness: 'immutable Git archive plus immutable installed dependency snapshot',
  base_url: baseURL,
  output_dir: output.outputDir,
  temporary_dir: output.tempDir,
};
writeFileSync(candidatePath, `${JSON.stringify(candidate, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
const candidateRecord = openPrivateFile(candidatePath, { trustedRoot: home, label: 'candidate metadata', finalMode: 0o600, privateDirectories: [outputRoot, output.runDir] });
const childEnv = {
  PATH: cleanPath,
  HOME: home,
  LANG: 'C.UTF-8',
  LC_ALL: 'C.UTF-8',
  TMPDIR: output.tempDir,
  E2E_MODE: 'local-acceptance',
  E2E_BASE_URL: baseURL,
  E2E_OUTPUT_DIR: output.outputDir,
  E2E_RESULTS_FILE: resultsPath,
  E2E_CANDIDATE_FILE: candidatePath,
};
console.log(`local UI acceptance: artifact=${artifactId} source=${source.head} url=${baseURL}`);
const snapshotWebDir = join(sourceCandidate.snapshotDir, 'web');
const cli = join(snapshotWebDir, 'node_modules/playwright/cli.js');
const result = spawnSync(process.execPath, [cli, 'test', `--config=${playwrightConfig}`, ...projects.map((name) => `--project=${name}`)], {
  cwd: snapshotWebDir,
  stdio: 'inherit',
  env: childEnv,
});
let finalError = '';
try {
  const afterSource = assertCleanReviewedTree();
  if (afterSource.head !== source.head || afterSource.tree !== source.tree) throw new Error('reviewed HEAD or tree changed during the browser run');
  if (hash(readFileSync(sourceCandidate.archivePath)) !== sourceCandidate.archiveSha256) throw new Error('reviewed source archive changed during the browser run');
  if (dependencyTreeSha256(sourceCandidate.snapshotDeps) !== sourceCandidate.dependencySha256) throw new Error('installed Playwright dependency snapshot changed during the browser run');
  if (dependencyTreeSha256(sourceCandidate.snapshotDir) !== sourceCandidate.snapshotSha256) throw new Error('immutable reviewed harness snapshot changed during the browser run');
  verifyOpenFile(candidateRecord, { trustedRoot: home, label: 'candidate metadata', finalMode: 0o600, privateDirectories: [outputRoot, output.runDir] });
  if (JSON.stringify(readRuntimeEvidenceBoundary('completion')) !== allocationAtStart) throw new Error('Home allocation changed between launch and finalization');
} catch (error) {
  finalError = error instanceof Error ? error.message : String(error);
  console.error(`local UI acceptance: BLOCKED: ${finalError}`);
}
closePrivateFile(candidateRecord);
if (finalError) process.exit(2);
process.exit(result.status ?? 1);

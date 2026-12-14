import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const playwrightCli = resolve(webDir, 'node_modules/.bin/playwright');
const mode = process.env.E2E_MODE ?? 'local-acceptance';
const listOnly = process.argv.slice(2);
if (listOnly.length && !(mode === 'hosted-diagnostic' && listOnly.length === 1 && listOnly[0] === '--list')) {
  console.error('e2e: arbitrary Playwright filters and options are disabled; use the fixed scenario inventory');
  process.exit(2);
}

if (mode === 'local-acceptance') {
  if (listOnly.length) process.exit(2);
  const gate = spawnSync(process.execPath, [resolve(webDir, 'scripts/local-ui-acceptance.mjs')], {
    cwd: webDir,
    stdio: 'inherit',
    env: process.env,
  });
  process.exit(gate.status ?? 1);
}
if (mode !== 'hosted-diagnostic') {
  console.error(`e2e: unsupported E2E_MODE ${mode}`);
  process.exit(2);
}
if (!existsSync(playwrightCli)) {
  console.error('e2e: Playwright is not installed; run `cd web && npm ci` before requesting a browser lease');
  process.exit(2);
}

const args = ['playwright', 'test', '--project=desktop', '--project=mobile'];
if (listOnly.length) args.push('--list');
const result = spawnSync(playwrightCli, args.slice(1), { cwd: webDir, encoding: 'utf8', env: process.env });
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);
if (listOnly.length) {
  const expected = JSON.parse(readFileSync(resolve(webDir, 'e2e/acceptance-inventory.json'), 'utf8')).sort();
  const actual = result.stdout.split(/\r?\n/).flatMap((line) => {
    const project = line.match(/^\s+\[(desktop|mobile)\]/)?.[1];
    if (!project) return [];
    const title = line.trim().split(' › ').at(-1);
    return title ? [`${project}::${title}`] : [];
  }).sort();
  if (!actual.length || JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error(`e2e listing: required inventory mismatch; expected=${expected.length} actual=${actual.length}`);
    process.exit(1);
  }
  console.log(`e2e listing: all ${expected.length} required scenarios are collected; no browser launched`);
}

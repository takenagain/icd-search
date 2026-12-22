import { createHash } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { userInfo } from 'node:os';
import { realpathSync } from 'node:fs';
import { assertSafePath, securePrivateDirectoryMode, openPrivateFile, verifyOpenFile, closePrivateFile } from '../scripts/local-acceptance-custody.mjs';
import { readRuntimeEvidenceBoundary } from '../scripts/runtime-evidence-producer.mjs';
import { acceptancePlan } from '../scripts/acceptance-plan.mjs';

/** @typedef {{ scenario: string, status: string, retry: number, duration_ms: number }} CollectedTest */
/** @typedef {{ schema: number, acceptance: string, artifact_id: string, allocation_sha256: string, source_sha: string, source_tree_sha: string, reviewed_archive_sha256: string, playwright_dependency_tree_sha256: string, reviewed_snapshot_sha256: string, reviewed_harness: string, base_url: string, output_dir: string, temporary_dir: string }} Candidate */

export default class LocalAcceptanceReporter {
  /** @type {string[]} */
  expected;
  /** @type {CollectedTest[]} */
  tests = [];
  /** @type {string[]} */
  configurationErrors = [];

  constructor() {
    this.expected = acceptancePlan(readRuntimeEvidenceBoundary('Playwright configuration').lifecycle.phase).inventory;
  }

  /** @param {import('playwright/types/testReporter').FullConfig} _config @param {import('playwright/types/testReporter').Suite} suite */
  onBegin(_config, suite) {
    const actual = suite.allTests().map((test) => `${test.parent.project()?.name}::${test.title}`).sort();
    const expected = [...this.expected].sort();
    if (!actual.length) this.configurationErrors.push('zero required scenarios were collected');
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      this.configurationErrors.push(`collected scenario inventory differs; expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
    }
  }

  /** @param {import('playwright/types/testReporter').TestCase} test @param {import('playwright/types/testReporter').TestResult} result */
  onTestEnd(test, result) {
    this.tests.push({
      scenario: `${test.parent.project()?.name}::${test.title}`,
      status: result.status,
      retry: result.retry,
      duration_ms: result.duration,
    });
  }

  /** @param {import('playwright/types/testReporter').FullResult} result */
  async onEnd(result) {
    const scenarios = this.tests.map((test) => test.scenario).sort();
    const expected = [...this.expected].sort();
    const failed = this.tests.filter((test) => test.status !== 'passed' || test.retry !== 0);
    if (!this.tests.length) this.configurationErrors.push('zero required scenarios completed');
    if (JSON.stringify(scenarios) !== JSON.stringify(expected)) this.configurationErrors.push('one or more required scenarios did not complete exactly once');
    if (failed.length) this.configurationErrors.push(`required scenarios were skipped, flaky, timed out, or failed: ${JSON.stringify(failed)}`);
    if (result.status !== 'passed') this.configurationErrors.push(`Playwright finished with status ${result.status}`);
    // A baseline run alone cannot satisfy the separately allocated restart repeat.
    if (readRuntimeEvidenceBoundary('completion').lifecycle.phase !== 'restart-verified') this.configurationErrors.push('Home restart/profile allocation has not been verified');

    const outputFile = process.env.E2E_RESULTS_FILE;
    const candidateFile = process.env.E2E_CANDIDATE_FILE;
    const home = realpathSync(userInfo().homedir);
    const outputRoot = join(home, '.local/share/icd-search/ui-runs');
    /** @type {ReturnType<typeof openPrivateFile> | undefined} */
    let candidateRecord;
    /** @type {Candidate | undefined} */
    let candidate;
    if (!outputFile || !candidateFile) this.configurationErrors.push('private candidate/result output paths are missing');
    if (outputFile && candidateFile) {
      if (dirname(candidateFile) !== dirname(outputFile) || dirname(dirname(candidateFile)) !== outputRoot) {
        this.configurationErrors.push('candidate and result files must share one owner-only ui-runs directory');
      }
      try {
        candidateRecord = openPrivateFile(candidateFile, {
          trustedRoot: home,
          label: 'candidate metadata',
          finalMode: 0o600,
          privateDirectories: [dirname(dirname(outputFile)), dirname(candidateFile)],
        });
        const parsedCandidate = /** @type {Candidate} */ (JSON.parse(candidateRecord.bytes.toString('utf8')));
        candidate = parsedCandidate;
        const runDir = dirname(candidateFile);
        if (dirname(parsedCandidate.output_dir) !== runDir || dirname(parsedCandidate.temporary_dir) !== runDir) throw new Error('browser output and temporary directories must stay inside the same per-run directory');
        securePrivateDirectoryMode(parsedCandidate.output_dir, { trustedRoot: home, label: 'Playwright output directory', privateDirectories: [outputRoot, runDir] });
        securePrivateDirectoryMode(parsedCandidate.temporary_dir, { trustedRoot: home, label: 'private browser temporary directory', privateDirectories: [outputRoot, runDir] });
        const admission = readRuntimeEvidenceBoundary('completion');
        if (createHash('sha256').update(JSON.stringify(admission)).digest('hex') !== parsedCandidate.allocation_sha256) throw new Error('runtime allocation differs from launcher candidate');
      } catch (error) {
        this.configurationErrors.push(`runtime evidence or candidate custody could not be verified at completion (${error instanceof Error ? error.message : String(error)})`);
      }
      try {
        if (candidateRecord) verifyOpenFile(candidateRecord, {
          trustedRoot: home,
          label: 'candidate metadata',
          finalMode: 0o600,
          privateDirectories: [dirname(dirname(outputFile)), dirname(candidateFile)],
        });
        assertSafePath(dirname(outputFile), {
          trustedRoot: home,
          label: 'per-run result directory',
          finalType: 'directory',
          privateDirectories: [dirname(dirname(outputFile)), dirname(outputFile)],
        });
        const report = {
          schema: 1,
          acceptance: 'local-full-ui',
          candidate,
          status: this.configurationErrors.length ? 'failed' : 'passed',
          required: this.expected.length,
          tests: this.tests.sort((a, b) => a.scenario.localeCompare(b.scenario)),
          errors: this.configurationErrors,
        };
        writeFileSync(outputFile, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
        chmodSync(outputFile, 0o600);
      } catch (error) {
        this.configurationErrors.push(`private result custody could not be verified (${error instanceof Error ? error.message : String(error)})`);
      }
      if (candidateRecord) closePrivateFile(candidateRecord);
    }
    for (const error of this.configurationErrors) console.error(`local UI acceptance gate: ${error}`);
    return this.configurationErrors.length ? { status: 'failed' } : undefined;
  }
}

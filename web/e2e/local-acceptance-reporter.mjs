import { createHash } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';

export default class LocalAcceptanceReporter {
  constructor() {
    this.expected = JSON.parse(readFileSync(new URL('./acceptance-inventory.json', import.meta.url), 'utf8'));
    this.tests = [];
    this.configurationErrors = [];
  }

  onBegin(_config, suite) {
    const actual = suite.allTests().map((test) => `${test.parent.project()?.name}::${test.title}`).sort();
    const expected = [...this.expected].sort();
    if (!actual.length) this.configurationErrors.push('zero required scenarios were collected');
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      this.configurationErrors.push(`collected scenario inventory differs; expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
    }
  }

  onTestEnd(test, result) {
    this.tests.push({
      scenario: `${test.parent.project()?.name}::${test.title}`,
      status: result.status,
      retry: result.retry,
      duration_ms: result.duration,
    });
  }

  async onEnd(result) {
    const scenarios = this.tests.map((test) => test.scenario).sort();
    const expected = [...this.expected].sort();
    const failed = this.tests.filter((test) => test.status !== 'passed' || test.retry !== 0);
    if (!this.tests.length) this.configurationErrors.push('zero required scenarios completed');
    if (JSON.stringify(scenarios) !== JSON.stringify(expected)) this.configurationErrors.push('one or more required scenarios did not complete exactly once');
    if (failed.length) this.configurationErrors.push(`required scenarios were skipped, flaky, timed out, or failed: ${JSON.stringify(failed)}`);
    if (result.status !== 'passed') this.configurationErrors.push(`Playwright finished with status ${result.status}`);

    const outputFile = process.env.E2E_RESULTS_FILE;
    const candidateFile = process.env.E2E_CANDIDATE_FILE;
    if (!outputFile || !candidateFile) this.configurationErrors.push('private candidate/result output paths are missing');
    if (outputFile && candidateFile) {
      try {
        const candidate = JSON.parse(readFileSync(candidateFile, 'utf8'));
        const receiptBytes = readFileSync(candidate.receipt_path);
        const currentReceiptSha = createHash('sha256').update(receiptBytes).digest('hex');
        if (currentReceiptSha !== candidate.receipt_sha256) this.configurationErrors.push('runtime image/source receipt changed during the browser run');
        const currentReceipt = JSON.parse(receiptBytes.toString('utf8'));
        if (currentReceipt.image_manifest_digest !== candidate.image_manifest_digest || currentReceipt.image_config_digest !== candidate.image_config_digest || currentReceipt.lease?.id !== candidate.lease_id || currentReceipt.lease?.run_id !== candidate.run_id) {
          this.configurationErrors.push('runtime receipt no longer identifies the browser-run candidate and lease');
        }
        const laneLease = JSON.parse(readFileSync(candidate.lease_file, 'utf8'));
        if (laneLease.id !== candidate.lease_id || laneLease.run_id !== candidate.run_id || laneLease.owner_uid !== process.getuid()) {
          this.configurationErrors.push('shared lane lease changed during the browser run');
        }
        if (laneLease.released !== false || !Number.isFinite(Date.parse(laneLease.expires_at)) || Date.parse(laneLease.expires_at) <= Date.now()) {
          this.configurationErrors.push('shared lane lease was released or expired before browser completion');
        }
        const hostLease = JSON.parse(readFileSync(candidate.host_lease_file, 'utf8'));
        if (hostLease.class !== 'browser' || hostLease.pid !== candidate.host_lease_pid) this.configurationErrors.push('shared host browser lease changed during the browser run');
        process.kill(Number(hostLease.pid), 0);
      } catch (error) {
        this.configurationErrors.push(`shared lease could not be rechecked at completion (${error.message})`);
      }
      const report = {
        schema: 1,
        acceptance: 'local-full-ui',
        candidate: JSON.parse(readFileSync(candidateFile, 'utf8')),
        status: this.configurationErrors.length ? 'failed' : 'passed',
        required: this.expected.length,
        tests: this.tests.sort((a, b) => a.scenario.localeCompare(b.scenario)),
        errors: this.configurationErrors,
      };
      writeFileSync(outputFile, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      chmodSync(outputFile, 0o600);
    }
    for (const error of this.configurationErrors) console.error(`local UI acceptance gate: ${error}`);
    return this.configurationErrors.length ? { status: 'failed' } : undefined;
  }
}

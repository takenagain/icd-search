import { readFileSync } from 'node:fs';

/** @param {string} name */
const read = (name) => JSON.parse(readFileSync(new URL(`../e2e/${name}`, import.meta.url), 'utf8'));

/**
 * The fixed cases for one admitted lifecycle phase, in run order. The 24 required cases never change;
 * the retained-profile case runs last in the baseline and first after the restart.
 * @param {unknown} phase
 * @returns {{ projects: string[], inventory: string[] }}
 */
export function acceptancePlan(phase) {
  if (phase !== 'baseline' && phase !== 'restart-verified') throw new Error(`Icdex acceptance refuses lifecycle phase: ${String(phase)}`);
  const cases = ['desktop', 'mobile'];
  return {
    projects: phase === 'baseline' ? [...cases, 'retained-seed'] : ['retained-reopen', ...cases],
    inventory: [...read('acceptance-inventory.json'), ...read('lifecycle-inventory.json')[phase]],
  };
}

import { readAppAllocation } from './native-runtime-admission.ts';

/**
 * Read only Home's finite app allocation and native metadata. No environment flag or receipt
 * can create admission. The allocation's byte hash must be bound by the active native lease.
 * @param {'preflight' | 'completion' | 'Playwright configuration'} boundary
 */
export function readRuntimeEvidenceBoundary(boundary) {
  try {
    return readAppAllocation();
  } catch (error) {
    throw new Error(`Icdex admission at ${boundary}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

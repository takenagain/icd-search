const status = Object.freeze({
  available: false,
  reason: 'the shared platform source has no admitted Icdex producer or consumer contract',
});

/**
 * The platform owns the runtime receipt and both boundary observations. Keep this adapter closed
 * until that owner and the acceptance reviewer agree on the producer contract. In particular,
 * do not infer deployment or lock custody from caller-supplied JSON or inherited environment.
 */
/** @param {'preflight' | 'completion' | 'Playwright configuration'} boundary */
export function readRuntimeEvidenceBoundary(boundary) {
  if (!status.available) {
    throw new Error(`Icdex runtime evidence producer unavailable at ${boundary}: ${status.reason}; acceptance remains blocked until the shared owner and reviewer agree on the interface`);
  }
  throw new Error('Icdex runtime evidence interface has not been implemented for an admitted producer');
}

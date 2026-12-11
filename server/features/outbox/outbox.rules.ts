// Pure delivery rules: retry timing and when to give up.

export const OUTBOX_MAX_ATTEMPTS = 10;
const FIRST_RETRY_MS = 60 * 1000;
const MAX_RETRY_MS = 6 * 60 * 60 * 1000;

/** Wait before the next try after `attempts` failed tries: 1 min, 2 min, 4 min ... at most 6 hours. */
export function retryDelayMs(attempts: number) {
  return Math.min(FIRST_RETRY_MS * 2 ** Math.max(0, attempts - 1), MAX_RETRY_MS);
}

/** A message that failed this many times is marked dead and never retried. */
export function isOutOfAttempts(attempts: number) {
  return attempts >= OUTBOX_MAX_ATTEMPTS;
}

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

/** Verification and reset emails to one address in one Cambodia day, together (owner's decision, 0090). */
export const ACCOUNT_EMAILS_PER_DAY = 5;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A sent message is deleted this long after it was sent: emails hold one-time links (owner's decision, M13). */
export const SENT_KEEP_MS = 7 * DAY_MS;
/** A dead message is deleted this long after it was made, leaving time to look at the failure (owner's decision, M13). */
export const DEAD_KEEP_MS = 30 * DAY_MS;

/** The times before which sent and dead messages are old enough to delete. */
export function outboxCleanupCutoffs(now: number) {
  return { sentBefore: now - SENT_KEEP_MS, deadCreatedBefore: now - DEAD_KEEP_MS };
}

import { API_KEY_ENDS_SOON_DAYS } from "#shared/api-keys";
import type { ApiKeyView } from "#shared/contracts/api-key";

const DAY_MS = 24 * 60 * 60 * 1000;

// Pure helpers for the key list: what to say about a key's dates.

interface IsExpiredOptions {
  key: Pick<ApiKeyView, "expiresAt">;
  now: number;
}

/**
 * True when the key's expiry has passed. The server deletes an expired key only when it is used or when the next key
 * is made, so an expired key can still be in the list: it is labelled, and revoking it removes the row.
 */
export function isExpired(options: IsExpiredOptions) {
  const { key, now } = options;
  return key.expiresAt <= now;
}

/** True for a key that still works but ends within API_KEY_ENDS_SOON_DAYS days: the list marks it (decision 0085). */
export function endsSoon(options: IsExpiredOptions) {
  const { key, now } = options;
  return !isExpired(options) && key.expiresAt - now <= API_KEY_ENDS_SOON_DAYS * DAY_MS;
}

/** "Mon, 5 Jan 2026": a date, in the reader's language and time zone. */
export function keyDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** When the key was last allowed to make a call, or "Never" while it hasn't been used. */
export function lastUsedText(key: Pick<ApiKeyView, "lastUsedAt">) {
  return key.lastUsedAt === null ? "Never" : keyDate(key.lastUsedAt);
}

/** The key's first characters, shown as a hint ("el_ab12cd34…"), or a dash if the row has none. */
export function startText(key: Pick<ApiKeyView, "start">) {
  return key.start ? `${key.start}…` : "—";
}

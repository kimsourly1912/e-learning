import { API_KEY_EXPIRY_DAYS, API_KEY_MAX_ACTIVE } from "#shared/api-keys";
import type { ApiKeyExpiryDays, ApiKeyScope } from "#shared/api-keys";

// Words for the API keys page (M22 part B): the scopes in plain language, and one message for each error code the
// apiKey procedures can answer (server/features/api-keys/api-keys.errors.ts and the shared codes).

export const SCOPE_LABELS: Record<ApiKeyScope, string> = {
  "course:import": "Import as new draft",
  "course:replace": "Replace drafts",
};

export function scopeLabel(scope: ApiKeyScope) {
  return SCOPE_LABELS[scope];
}

const MESSAGES: Record<string, string> = {
  REAUTH_REQUIRED: "Your last sign-in was more than 24 hours ago. Sign out and sign in again, then make the key.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  API_KEY_LIMIT: `You already have ${API_KEY_MAX_ACTIVE} keys. Revoke a key first.`,
  API_KEY_NOT_FOUND: "That key is already gone. The list was reloaded.",
  VALIDATION_FAILED: "Check the name (1 to 32 characters) and the expiry, then try again.",
  FORBIDDEN: "This area is for the course author only.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

/** The answers that need a new sign-in, not a retry. */
export const SIGN_IN_AGAIN_CODES = ["REAUTH_REQUIRED", "UNAUTHENTICATED"];

export function apiKeyErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

/**
 * What a create that never got an answer (a dropped connection or a server error) says. The key may have been made
 * even though its text never arrived, and it can't be shown again, so the author is told to look in the list.
 */
export const CREATE_UNCONFIRMED_MESSAGE =
  "We couldn't confirm the key was made. Close this and check the list. A key you never saw can be revoked.";

/** One radio per choice the server allows (7, 30 or 90 days). */
export const EXPIRY_ITEMS: { label: string; value: ApiKeyExpiryDays }[] = API_KEY_EXPIRY_DAYS.map((days) => ({ label: `${days} days`, value: days }));

export const KEY_SHOWN_ONCE_TEXT =
  "You won't see this key again. Store it in a password manager or your agent's environment variable ELEARNING_API_KEY.";

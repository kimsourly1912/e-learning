import { appError } from "#server/utils/errors";

// API key error codes (M22). The API keys page shows a clear message for each.

/** Making a key needs a sign-in in the last 24 hours, so a session left open on a shared computer can't make one. */
export function reauthRequiredError() {
  return appError({ code: "REAUTH_REQUIRED", status: 403, message: "Sign in again to make an API key" });
}

/** At most 5 unexpired keys at once. */
export function apiKeyLimitError(max: number) {
  return appError({
    code: "API_KEY_LIMIT",
    status: 409,
    message: `You can have at most ${max} keys. Revoke one first.`,
    data: { max },
  });
}

/** Another user's key, or one already revoked or deleted after it expired. */
export function apiKeyNotFoundError() {
  return appError({ code: "API_KEY_NOT_FOUND", status: 404, message: "API key not found" });
}

// Messages for the author application and profile error codes (server/features/authors) and the shared ones.

const MESSAGES: Record<string, string> = {
  APPLICATIONS_CLOSED: "Applications are closed right now.",
  EMAIL_NOT_VERIFIED: "Verify your email first.",
  APPLICATION_PENDING: "You already have a request waiting.",
  APPLICATION_WAIT: "You can't send a new request yet.",
  APPLICATION_DECIDED: "The admin has already decided this request.",
  APPLICATION_NOT_FOUND: "That request no longer exists.",
  ALREADY_AUTHOR: "You're already an author.",
  PUBLIC_NAME_NOT_ALLOWED: "That public name isn't allowed. Choose another one.",
  PUBLIC_NAME_RESERVED: "This name uses a word kept for the site.",
  PUBLIC_NAME_TAKEN: "Another author already uses this name, or one that looks the same.",
  USER_SUSPENDED: "This account is suspended, so it can't ask to become an author.",
  TURNSTILE_FAILED: "The check didn't pass. Complete it again, then send.",
  UNAVAILABLE: "The check isn't working right now. Try again in a few minutes.",
  VERSION_CONFLICT: "This changed in another tab or window.",
  VALIDATION_FAILED: "Check the fields and try again.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
  FORBIDDEN: "You can't send a request from this account.",
};

export function authorsErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

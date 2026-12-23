// Messages for the admin procedures' error codes (server/features/authors) and the shared ones.

export const ADMIN_ONLY = "This page is for admins only.";

const MESSAGES: Record<string, string> = {
  APPLICATION_NOT_FOUND: "That request no longer exists.",
  APPLICATION_DECIDED: "This request was already decided or withdrawn.",
  VERSION_CONFLICT: "This request changed while you were reading it. Read it again, then decide.",
  ALREADY_AUTHOR: "This account is already an author.",
  USER_NOT_FOUND: "No account has this email. Ask the person to sign up first.",
  USER_NOT_VERIFIED: "This account hasn't verified its email yet.",
  AUTHOR_REVOKED: "This account's author access was revoked, so it can't be granted again here.",
  PUBLIC_NAME_NOT_ALLOWED: "That public name isn't allowed. Choose another one.",
  VALIDATION_FAILED: "Check the fields and try again.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
  FORBIDDEN: ADMIN_ONLY,
};

export function adminErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

export const APPLICATION_BADGES = {
  pending: { label: "Waiting", color: "warning" },
  approved: { label: "Approved", color: "success" },
  rejected: { label: "Rejected", color: "error" },
  withdrawn: { label: "Withdrawn", color: "neutral" },
} as const;

// The actions on accounts and courses (M28, decision 0068). Their codes mean something else than the ones above.
const ACTION_MESSAGES: Record<string, string> = {
  REAUTH_REQUIRED: "Sign in again to do this. Admin actions need a sign-in from the last 24 hours.",
  INVALID_STATE: "Someone already changed this. What you see now is the latest.",
  VERSION_CONFLICT: "Someone changed this course. What you see now is the latest. Check it, then try again.",
  ADMIN_ACCOUNT: "Admin accounts can't be suspended or revoked, your own included.",
  USER_NOT_FOUND: "This account no longer exists.",
  COURSE_NOT_FOUND: "This course no longer exists.",
};

export function adminActionErrorMessage(code: string) {
  return ACTION_MESSAGES[code] ?? adminErrorMessage(code);
}

import { ACCOUNT_SUSPENDED } from "#shared/auth";

// Messages for Better Auth's error codes. Anything else gets a generic message; the server never
// says whether an email has an account on the password reset form.

/** Our own code, for a request that got no answer (auth-client.ts). */
export const NO_ANSWER = "NO_ANSWER";

const SUSPENDED = "This account is suspended.";

const MESSAGES: Record<string, string> = {
  [ACCOUNT_SUSPENDED]: SUSPENDED,
  [NO_ANSWER]: "We couldn't reach the server. Check your connection and try again.",
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match.",
  USER_ALREADY_EXISTS: "An account with this email already exists. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with this email already exists. Sign in instead.",
  PASSWORD_TOO_SHORT: "Use at least 8 characters.",
  PASSWORD_TOO_LONG: "Use at most 128 characters.",
  INVALID_TOKEN: "This link is no longer valid. Ask for a new one.",
  TOKEN_EXPIRED: "This link has expired. Ask for a new one.",
  RATE_LIMITED: "Too many tries. Wait a minute and try again.",
  MISSING_RESPONSE: "Please complete the check above.",
  VERIFICATION_FAILED: "The check failed. Please try it again.",
};

export function authErrorMessage(error: { code?: string; status?: number } | null | undefined) {
  if (!error) return "Something went wrong. Try again.";
  if (error.status === 429) return MESSAGES.RATE_LIMITED!;
  return (error.code && MESSAGES[error.code]) || "Something went wrong. Try again.";
}

// Better Auth sends a failed Google sign-in back to the sign-in page with ?error=<code>.
const GOOGLE_MESSAGES: Record<string, string> = {
  // Google's email matches an email/password account that isn't verified yet. Better Auth won't link them,
  // so nobody can sign up with someone else's email and later take over their Google sign-in.
  account_not_linked:
    "This email already has an account that signs in with a password and isn't verified yet. Sign in with your "
    + "password (or reset it), verify your email in Settings, then Google sign-in will work.",
  access_denied: "Google sign-in was cancelled.",
  [ACCOUNT_SUSPENDED]: SUSPENDED,
};

/** The message for a failed Google sign-in, from the sign-in page's ?error= value (null if there is none). */
export function googleSignInErrorMessage(error: unknown) {
  const code = Array.isArray(error) ? error.at(-1) : error;
  if (typeof code !== "string" || code === "") return null;
  return GOOGLE_MESSAGES[code] ?? "Google sign-in didn't finish. Try again.";
}

// Messages for Better Auth's error codes. Anything else gets a generic message; the server never
// says whether an email has an account on the password reset form.

const MESSAGES: Record<string, string> = {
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

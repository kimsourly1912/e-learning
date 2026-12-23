// Messages for the certificate procedures' error codes (server/features/certificates/certificates.errors.ts) and the
// profile's name lock.

const MESSAGES: Record<string, string> = {
  CERTIFICATE_NOT_FOUND: "No certificate found with that id.",
  VERSION_CONFLICT: "This certificate was fixed since you opened it. The current name is shown above: check it, then press the button again.",
  VALIDATION_FAILED: "Check the fields and try again. The name needs Latin letters only.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  FORBIDDEN: "This page is for admins only.",
  REAUTH_REQUIRED: "Sign in again to do this. Admin actions need a sign-in from the last 24 hours.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

export function certificateErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

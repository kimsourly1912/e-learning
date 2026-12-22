// Messages for the profile procedures' error codes (server/features/profiles/profiles.errors.ts).

const MESSAGES: Record<string, string> = {
  NICKNAME_TAKEN: "That nickname is taken.",
  NICKNAME_NOT_ALLOWED: "That nickname is not allowed. Try another one.",
  NICKNAME_CHANGE_TOO_SOON: "You can change your nickname once every 30 days.",
  CERTIFICATE_NAME_LOCKED: "Your certificate name is locked because you already have a certificate. Ask the course's author to fix a typo.",
  VERSION_CONFLICT: "Your profile changed in another tab. We loaded the latest version; check it and save again.",
  VALIDATION_FAILED: "Check the fields and try again.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

export function profileErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

// Messages for the report procedures' error codes (server/features/reports/reports.errors.ts) and the shared ones.
// One message per code, for the learner's report dialog and the author's review queue.

const MESSAGES: Record<string, string> = {
  NICKNAME_NOT_FOUND: "No learner has that nickname any more. It may have just changed. Reload the board.",
  REPORT_SELF: "You can't report your own nickname.",
  ALREADY_REPORTED: "You already reported this nickname.",
  EMAIL_NOT_VERIFIED: "Verify your email first. Then you can report a nickname.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "You are reporting too fast. Wait a minute and try again.",
  VALIDATION_FAILED: "That nickname can't be reported.",
  FORBIDDEN: "Only the course author can review reports.",
  REPORT_NOT_FOUND: "This report no longer exists. The list was reloaded.",
  REPORT_RESOLVED: "Another decision already closed this report. The list was reloaded.",
  NICKNAME_CHANGED: "The learner has already changed this nickname, so it can't be reset. The list was reloaded: dismiss the report.",
};

export function reportErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

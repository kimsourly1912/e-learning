// Messages for the report procedures' error codes (server/features/reports/reports.errors.ts) and the shared ones.
// One message per code, for the learner's report dialog and the admin's review queue.

import type { CourseReportReason } from "#shared/course-reports";

const MESSAGES: Record<string, string> = {
  NICKNAME_NOT_FOUND: "No learner has that nickname any more. It may have just changed. Reload the board.",
  REPORT_SELF: "You can't report your own nickname.",
  ALREADY_REPORTED: "You already reported this nickname.",
  EMAIL_NOT_VERIFIED: "Verify your email first. Then you can report a nickname.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "You are reporting too fast. Wait a minute and try again.",
  VALIDATION_FAILED: "That nickname can't be reported.",
  FORBIDDEN: "This page is for admins only.",
  REPORT_NOT_FOUND: "This report no longer exists. The list was reloaded.",
  REPORT_RESOLVED: "Another decision already closed this report. The list was reloaded.",
  NICKNAME_CHANGED: "The learner has already changed this nickname, so it can't be reset. The list was reloaded: dismiss the report.",
};

export function reportErrorMessage(code: string) {
  return MESSAGES[code] ?? "Something went wrong. Try again.";
}

// "Report this course" (M28, decision 0078). Its own list: a rate limit and "not found" read differently here.
const COURSE_MESSAGES: Record<string, string> = {
  REPORT_ALREADY_OPEN: "You already reported this course. The admin will look at it.",
  REPORT_OWN_COURSE: "You can't report your own course.",
  COURSE_NOT_FOUND: "This course isn't available any more.",
  EMAIL_NOT_VERIFIED: "Verify your email first. Then you can report a course.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "Too many reports. Try again in a minute.",
  VALIDATION_FAILED: "Check the fields and try again.",
};

export function courseReportErrorMessage(code: string) {
  return COURSE_MESSAGES[code] ?? "Something went wrong. Try again.";
}

export const COURSE_REPORT_REASON_LABELS: Record<CourseReportReason, string> = {
  spam: "It is spam",
  copied: "It is copied from someone else",
  harmful: "It is harmful",
  misleading: "It is misleading",
  other: "Something else",
};

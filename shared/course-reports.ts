import { longText } from "./authors";

// Course report values both sides need (M28, decision 0078).

export const COURSE_REPORT_REASONS = ["spam", "copied", "harmful", "misleading", "other"] as const;
export type CourseReportReason = (typeof COURSE_REPORT_REASONS)[number];

export const COURSE_REPORT_NOTE_MAX = 500;

/** What the learner adds in their own words. Required for "other"; left out, not empty, for none. */
export const courseReportNoteSchema = longText({ max: COURSE_REPORT_NOTE_MAX, empty: "Say what is wrong" });

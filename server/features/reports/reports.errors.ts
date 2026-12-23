import { appError } from "#server/utils/errors";

// Nickname report error codes. The client shows a clear message for each.

/** No learner holds the nickname (it changed, or never existed). */
export function nicknameNotFoundError() {
  return appError({ code: "NICKNAME_NOT_FOUND", status: 404, message: "No learner has that nickname" });
}

/** A learner can't report their own nickname. */
export function reportSelfError() {
  return appError({ code: "REPORT_SELF", status: 400, message: "You can't report your own nickname" });
}

/** The caller already reported this nickname of this learner (data-model: one report per reporter and nickname). */
export function alreadyReportedError() {
  return appError({ code: "ALREADY_REPORTED", status: 409, message: "You already reported this nickname" });
}

export function reportNotFoundError() {
  return appError({ code: "REPORT_NOT_FOUND", status: 404, message: "Report not found" });
}

/** The report was closed already (another tab, or a decision on the same nickname). */
export function reportResolvedError() {
  return appError({ code: "REPORT_RESOLVED", status: 409, message: "This report was already resolved" });
}

/** A reset of a nickname the learner no longer holds. Dismiss the report instead. */
export function nicknameChangedError() {
  return appError({ code: "NICKNAME_CHANGED", status: 409, message: "The learner has changed this nickname already" });
}

// Course reports (M28, decision 0078).

export function reportOwnCourseError() {
  return appError({ code: "REPORT_OWN_COURSE", status: 400, message: "You can't report your own course" });
}

/** The caller's earlier report of this course still waits for the admin. */
export function reportAlreadyOpenError() {
  return appError({ code: "REPORT_ALREADY_OPEN", status: 409, message: "You already reported this course" });
}

/** A report came in since the admin read the list. */
export function reportsChangedError(reportCount: number) {
  return appError({ code: "REPORTS_CHANGED", status: 409, message: "This course has new reports", data: { reportCount } });
}

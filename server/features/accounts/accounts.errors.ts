import { appError } from "#server/utils/errors";

// Account deletion error codes. The settings page shows a clear message for each.

/** An admin account can't be deleted from the site: it could lose its only admin (M27, decision 0067). */
export function adminAccountError() {
  return appError({ code: "ADMIN_ACCOUNT", status: 403, message: "An admin account can't be deleted" });
}

/** The account owns a course that has left draft: learners may be in it, so it keeps its owner (owner's decision, M27). */
export function authorHasCoursesError() {
  return appError({ code: "AUTHOR_HAS_COURSES", status: 403, message: "You own a course that has been published" });
}

/** The session signed in more than 24 hours ago. The page asks the learner to sign in again, then retry. */
export function reauthRequiredError() {
  return appError({ code: "REAUTH_REQUIRED", status: 403, message: "Sign in again to delete your account" });
}

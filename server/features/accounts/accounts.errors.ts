import { appError } from "#server/utils/errors";

// Account deletion error codes. The settings page shows a clear message for each.

/** The author account can't be deleted from the site: the site would lose its only author (owner's decision, M13). */
export function authorAccountError() {
  return appError("AUTHOR_ACCOUNT", { status: 403, message: "The author account can't be deleted" });
}

/** The session signed in more than 24 hours ago. The page asks the learner to sign in again, then retry. */
export function reauthRequiredError() {
  return appError("REAUTH_REQUIRED", { status: 403, message: "Sign in again to delete your account" });
}

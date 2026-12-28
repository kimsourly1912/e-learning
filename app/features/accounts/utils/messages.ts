// Messages for the account.delete error codes (server/features/accounts) and the shared ones.

const MESSAGES: Record<string, string> = {
  REAUTH_REQUIRED: "Sign in again to delete your account.",
  ADMIN_ACCOUNT: "An admin account can't be deleted from the site.",
  AUTHOR_HAS_COURSES: "You own a course that learners may be taking, so this account can't be deleted. If no learner started it, archive it and delete it first.",
  UNAUTHENTICATED: "Your session ended. Sign in again.",
  RATE_LIMITED: "Too many requests. Wait a minute and try again.",
};

export function accountErrorMessage(code: string) {
  // An unknown answer (a dropped connection, a server error) may come after the delete went through, so this never
  // says that nothing was deleted.
  return MESSAGES[code] ?? "We couldn't confirm the delete. Reload the page to check.";
}

/** The word the learner types before the delete button works. The server doesn't check it (it is a typing guard only). */
export const DELETE_CONFIRM_WORD = "DELETE";

import { appError, sharedError } from "#server/utils/errors";

// Author and application error codes (M27). The client shows a clear message for each.

/** Applications are switched off (AUTHOR_APPLICATIONS_OPEN isn't "true"). */
export function applicationsClosedError() {
  return appError({ code: "APPLICATIONS_CLOSED", status: 403, message: "Author applications are closed" });
}

export function applicationPendingError() {
  return appError({ code: "APPLICATION_PENDING", status: 409, message: "You already have a request waiting" });
}

/** Within 30 days of a rejection. */
export function applicationWaitError(reapplyAt: number) {
  return appError({ code: "APPLICATION_WAIT", status: 409, message: "You can't apply again yet", data: { reapplyAt } });
}

export function publicNameNotAllowedError() {
  return appError({ code: "PUBLIC_NAME_NOT_ALLOWED", status: 400, message: "This name isn't allowed" });
}

export function turnstileFailedError() {
  return appError({ code: "TURNSTILE_FAILED", status: 400, message: "The check that you're human failed" });
}

/** Also for someone else's request, so ids tell nothing. */
export function applicationNotFoundError() {
  return appError({ code: "APPLICATION_NOT_FOUND", status: 404, message: "Request not found" });
}

/** The request was approved, rejected or withdrawn already. */
export function applicationDecidedError() {
  return appError({ code: "APPLICATION_DECIDED", status: 409, message: "This request is already closed" });
}

export function alreadyAuthorError() {
  return appError({ code: "ALREADY_AUTHOR", status: 409, message: "This account is already an author" });
}

/** A revoked author comes back through admin.author.restore, never through a new grant. */
export function authorRevokedError() {
  return appError({ code: "AUTHOR_REVOKED", status: 409, message: "This author was revoked" });
}

export function userNotFoundError() {
  return appError({ code: "USER_NOT_FOUND", status: 404, message: "No account has this email" });
}

export function userNotVerifiedError() {
  return appError({ code: "USER_NOT_VERIFIED", status: 409, message: "This account hasn't verified its email" });
}

export function staleVersionError(currentVersion: number) {
  return sharedError({ code: "VERSION_CONFLICT", data: { currentVersion } });
}

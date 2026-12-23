import { appError, sharedError } from "#server/utils/errors";
import type { NewAuthorRefusal } from "./authors.rules";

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

/** The name holds a word that belongs to the site ("official", "admin"). */
export function publicNameReservedError() {
  return appError({ code: "PUBLIC_NAME_RESERVED", status: 400, message: "This name holds a reserved word" });
}

/** Another author has this name, give or take case, spaces and punctuation. A revoked author's name stays taken. */
export function publicNameTakenError() {
  return appError({ code: "PUBLIC_NAME_TAKEN", status: 409, message: "Another author has this name" });
}

/** Within 30 days of the last change. */
export function publicNameChangeTooSoonError(nextPublicNameChangeAt: number) {
  return appError({ code: "PUBLIC_NAME_CHANGE_TOO_SOON", status: 409, message: "You can't change your public name yet", data: { nextPublicNameChangeAt } });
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

/** The admin lifts the suspension first. */
export function userSuspendedError() {
  return appError({ code: "USER_SUSPENDED", status: 409, message: "This account is suspended" });
}

const NEW_AUTHOR_ERRORS = {
  AUTHOR_REVOKED: authorRevokedError,
  ALREADY_AUTHOR: alreadyAuthorError,
  USER_SUSPENDED: userSuspendedError,
  USER_NOT_VERIFIED: userNotVerifiedError,
};

/** The refusal of an account that can't become an author, whoever asks. */
export function newAuthorError(refusal: NewAuthorRefusal) {
  return NEW_AUTHOR_ERRORS[refusal]();
}

export function staleVersionError(currentVersion: number) {
  return sharedError({ code: "VERSION_CONFLICT", data: { currentVersion } });
}

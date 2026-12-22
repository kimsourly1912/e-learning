import { appError } from "#server/utils/errors";

// Profile error codes. The client shows a clear message for each.

/** Another learner holds this nickname (ignoring case). Caught from the unique index. */
export function nicknameTakenError() {
  return appError({ code: "NICKNAME_TAKEN", status: 409, message: "That nickname is taken" });
}

/** The nickname contains a banned word or is a reserved name. */
export function nicknameNotAllowedError() {
  return appError({ code: "NICKNAME_NOT_ALLOWED", status: 400, message: "That nickname is not allowed" });
}

/** The nickname changed less than 30 days ago. */
export function nicknameChangeTooSoonError(nextChangeAt: number) {
  return appError({
    code: "NICKNAME_CHANGE_TOO_SOON",
    status: 409,
    message: "The nickname can change once every 30 days",
    data: { nextChangeAt },
  });
}

/**
 * The first certificate was issued, so only the author's typo fix can change the name now (owner's decision, Dec 12,
 * 2026; spec "Certificates"). The client tells the learner to ask the author.
 */
export function certificateNameLockedError() {
  return appError({
    code: "CERTIFICATE_NAME_LOCKED",
    status: 409,
    message: "Your certificate name is locked because you already have a certificate. Ask the author to fix a typo.",
  });
}

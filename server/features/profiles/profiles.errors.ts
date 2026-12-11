import { appError } from "#server/utils/errors";

// Profile error codes. The client shows a clear message for each.

/** Another learner holds this nickname (ignoring case). Caught from the unique index. */
export function nicknameTakenError() {
  return appError("NICKNAME_TAKEN", { status: 409, message: "That nickname is taken" });
}

/** The nickname contains a banned word or is a reserved name. */
export function nicknameNotAllowedError() {
  return appError("NICKNAME_NOT_ALLOWED", { status: 400, message: "That nickname is not allowed" });
}

/** The nickname changed less than 30 days ago. */
export function nicknameChangeTooSoonError(nextChangeAt: number) {
  return appError("NICKNAME_CHANGE_TOO_SOON", {
    status: 409,
    message: "The nickname can change once every 30 days",
    data: { nextChangeAt },
  });
}

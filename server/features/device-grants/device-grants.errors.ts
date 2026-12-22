import { appError } from "#server/utils/errors";

// Error codes of approve first, then upload (M26).

/** Unknown, expired and already decided codes answer the same. */
export function deviceCodeNotFoundError() {
  return appError({ code: "DEVICE_CODE_NOT_FOUND", status: 404, message: "This code doesn't exist or has expired. Ask your AI for a new one." });
}

export function tooManyOpenCodesError(retryAfterSeconds: number) {
  return appError({
    code: "TOO_MANY_OPEN_CODES",
    status: 429,
    message: "Too many codes are waiting to be allowed. Use one of them, or wait until they expire.",
    data: { retryAfterSeconds },
  });
}

/** One message for a missing, wrong, used or expired token, so a caller learns nothing about which. */
export function uploadTokenInvalidError() {
  return appError({
    code: "UPLOAD_TOKEN_INVALID",
    status: 401,
    message: "The upload token is missing, wrong, used or expired. Ask for a new code.",
  });
}

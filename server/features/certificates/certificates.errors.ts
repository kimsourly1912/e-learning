import { appError } from "#server/utils/errors";

// Certificate error codes.

/**
 * No such certificate for this caller. One answer for an unknown id, a mistyped id, a deleted account's certificate
 * and (on download) someone else's certificate, so an id can't be probed.
 */
export function certificateNotFoundError() {
  return appError({ code: "CERTIFICATE_NOT_FOUND", status: 404, message: "Certificate not found" });
}

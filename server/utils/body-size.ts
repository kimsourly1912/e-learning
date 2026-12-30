import { COURSE_IMPORT_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";
import { COURSE_UPLOAD_API_PATH, COURSE_UPLOAD_MAX_BYTES } from "#shared/device-grants";
import { COURSE_FILE_LIMITS, COURSE_FORMAT_CHECK_PATH } from "#shared/documents/course-file";
import { LESSON_FORMAT_CHECK_MAX_BYTES, LESSON_FORMAT_CHECK_PATH } from "#shared/documents/lesson-file";
import { cleanPath } from "./path";
import { isMultipart, MAX_JSON_BODY_BYTES, MAX_UPLOAD_BODY_BYTES, payloadTooLarge } from "./request-body";

// The size a request's body may have, decided from its headers alone. server/worker-entry.ts asks before Nitro reads the
// body into memory. Pure and tested. request-body.ts runs later, once it is known who is asking.

/** Auth calls, device codes and every address without its own limit: a few short fields. */
export const MAX_SMALL_BODY_BYTES = 16 * 1024;

/** Addresses with their own limit, the same one their handler checks. */
const PATH_LIMITS = new Map<string, number>([
  [COURSE_IMPORT_API_PATH, COURSE_FILE_LIMITS.packageBytes],
  [COURSE_REPLACE_API_PATH, COURSE_FILE_LIMITS.packageBytes],
  [COURSE_UPLOAD_API_PATH, COURSE_UPLOAD_MAX_BYTES],
  [COURSE_FORMAT_CHECK_PATH, COURSE_FILE_LIMITS.packageBytes],
  [LESSON_FORMAT_CHECK_PATH, LESSON_FORMAT_CHECK_MAX_BYTES],
]);

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface BodySizeRuleOptions {
  method: string;
  path: string;
  contentType: string | null;
  contentLength: string | null;
  hasBody: boolean;
}

export interface BodySizeRefusal {
  status: 411 | 413;
  code: "LENGTH_REQUIRED" | "PAYLOAD_TOO_LARGE";
  message: string;
}

function maxBodyBytes(options: Pick<BodySizeRuleOptions, "path" | "contentType">) {
  const path = cleanPath(options.path);
  if (path.startsWith("/rpc/")) return isMultipart(options.contentType) ? MAX_UPLOAD_BODY_BYTES : MAX_JSON_BODY_BYTES;
  return PATH_LIMITS.get(path) ?? MAX_SMALL_BODY_BYTES;
}

/** Why this request's body may not be read, or null when it may. */
export function bodySizeRefusal(options: BodySizeRuleOptions): BodySizeRefusal | null {
  const { method, path, contentType, contentLength, hasBody } = options;
  if (!BODY_METHODS.has(method.toUpperCase()) || !hasBody) return null;
  if (contentLength === null || !/^\d+$/.test(contentLength)) {
    return { status: 411, code: "LENGTH_REQUIRED", message: "Send the request with a Content-Length header" };
  }
  if (Number(contentLength) <= maxBodyBytes({ path, contentType })) return null;
  const { status, code, message } = payloadTooLarge();
  return { status, code, message };
}

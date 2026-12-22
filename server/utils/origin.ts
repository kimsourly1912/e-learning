import { COURSE_IMPORT_API_PATH, COURSE_REPLACE_API_PATH } from "#shared/api-keys";
import { COURSE_UPLOAD_API_PATH, DEVICE_CODE_API_PATH, DEVICE_TOKEN_API_PATH } from "#shared/device-grants";
import { COURSE_FORMAT_CHECK_PATH } from "#shared/documents/course-file";
import { LESSON_FORMAT_CHECK_PATH } from "#shared/documents/lesson-file";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * POSTs open to any caller, with or without an Origin, because a forged cross-site request can do nothing a direct one
 * can't. Exact paths only (the query is ignored, no other variants): anything else keeps the guard.
 * - The public lesson format check (M18, decision 0052): stores nothing, reads no cookie. Rate limited per IP, failing
 *   closed.
 * - The public course format check (M19, decision 0056): the same, with its own, tighter limit.
 * - The course import API (M22, decision 0058): it writes, but only with an API key from the Authorization header and
 *   never reads a cookie, so the browser's ambient credentials give a forged request nothing. Another site's page
 *   can't add an Authorization header without a CORS preflight, which nothing on this site answers. Agents call it
 *   with no Origin. Rate limited per IP (RATE_LIMIT_API), failing closed.
 * - Approve first, then upload (M26, decision 0066): asking for a code and polling save no course and read no cookie;
 *   the upload reads only an upload token from the Authorization header, like the import API. Rate limited per IP,
 *   failing closed.
 */
export const ORIGIN_EXEMPT_POSTS: ReadonlySet<string> = new Set([
  LESSON_FORMAT_CHECK_PATH,
  COURSE_FORMAT_CHECK_PATH,
  COURSE_IMPORT_API_PATH,
  COURSE_REPLACE_API_PATH,
  DEVICE_CODE_API_PATH,
  DEVICE_TOKEN_API_PATH,
  COURSE_UPLOAD_API_PATH,
]);

export interface OriginCheckOptions {
  method: string;
  /** The Origin request header, if any. */
  origin: string | undefined;
  /** The host this request was sent to (Host header). */
  host: string;
  /** The request path, with its query if any. */
  path: string;
}

/**
 * True if a request may change things. Browsers send Origin on every cross-site and same-site
 * POST/PUT/PATCH/DELETE, so a write with no Origin or another site's Origin is refused (CSRF guard).
 * Reads (GET, HEAD, OPTIONS) change nothing and pass.
 */
export function isAllowedOrigin(options: OriginCheckOptions) {
  const { method, origin, host, path } = options;
  if (!UNSAFE_METHODS.has(method.toUpperCase())) return true;
  if (method.toUpperCase() === "POST" && ORIGIN_EXEMPT_POSTS.has(path.split("?")[0]!)) return true;
  if (!origin || origin === "null") return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

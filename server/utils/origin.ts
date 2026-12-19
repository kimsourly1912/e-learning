import { COURSE_FORMAT_CHECK_PATH } from "#shared/documents/course-file";
import { LESSON_FORMAT_CHECK_PATH } from "#shared/documents/lesson-file";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * POSTs open to any caller, with or without an Origin: they store nothing and read no cookie, so a forged request
 * can do nothing a direct one can't. Exact paths only (no query, no variants): anything else keeps the guard.
 * - The public lesson format check (M18, decision 0052). Rate limited per IP, failing closed.
 * - The public course format check (M19, decision 0056). Rate limited per IP (its own, tighter limit), failing closed.
 */
export const ORIGIN_EXEMPT_POSTS: ReadonlySet<string> = new Set([LESSON_FORMAT_CHECK_PATH, COURSE_FORMAT_CHECK_PATH]);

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

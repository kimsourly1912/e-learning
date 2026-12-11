const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface OriginCheckOptions {
  method: string;
  /** The Origin request header, if any. */
  origin: string | undefined;
  /** The host this request was sent to (Host header). */
  host: string;
}

/**
 * True if a request may change things. Browsers send Origin on every cross-site and same-site
 * POST/PUT/PATCH/DELETE, so a write with no Origin or another site's Origin is refused (CSRF guard).
 * Reads (GET, HEAD, OPTIONS) change nothing and pass.
 */
export function isAllowedOrigin(options: OriginCheckOptions) {
  const { method, origin, host } = options;
  if (!UNSAFE_METHODS.has(method.toUpperCase())) return true;
  if (!origin || origin === "null") return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

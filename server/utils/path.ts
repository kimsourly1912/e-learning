// Request paths compared against fixed lists (rate limits, CSP pages, auth routes).

/** The path without its query, with repeated slashes collapsed and no trailing slash. */
export function cleanPath(path: string) {
  const pathname = path.split("?")[0]?.replace(/\/{2,}/g, "/") ?? "/";
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.replace(/\/+$/, "") : pathname;
}

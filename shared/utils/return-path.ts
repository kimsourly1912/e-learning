// Where to send someone after sign-in or sign-up. Only a path on this site is allowed, never another
// site: "//evil.example", "/\evil.example", "https://evil.example" and anything odd fall back to "/".

const FALLBACK = "/";
const PLACEHOLDER_ORIGIN = "https://same-site.invalid";

function hasBackslashOrControl(value: string) {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (char === "\\" || code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Returns `value` if it is a same-site path ("/courses/x?tab=1#a"), otherwise "/".
 * Browsers treat "//host" and "/\host" as other sites, and strip tabs and newlines inside URLs,
 * so all of those are refused before the URL is parsed.
 */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000) return FALLBACK;
  if (!value.startsWith("/") || value.startsWith("//")) return FALLBACK;
  if (hasBackslashOrControl(value)) return FALLBACK;
  try {
    const url = new URL(value, PLACEHOLDER_ORIGIN);
    if (url.origin !== PLACEHOLDER_ORIGIN) return FALLBACK;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return FALLBACK;
  }
}

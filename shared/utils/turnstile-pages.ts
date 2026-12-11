// Pages that show the Cloudflare Turnstile widget. The server gives them a CSP that allows Turnstile's script
// and frame (server/plugins/csp.ts). A page keeps the CSP of the document it was loaded with, so moving to one
// of these pages must be a full page load, never client-side navigation.

export const TURNSTILE_PAGES = new Set(["/sign-up", "/reset-password", "/verify-email", "/settings"]);

/** True if `path` ("/settings?tab=1") is a Turnstile page, so a link or redirect to it must load the page fully. */
export function isTurnstilePage(path: string) {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  return TURNSTILE_PAGES.has(pathname);
}

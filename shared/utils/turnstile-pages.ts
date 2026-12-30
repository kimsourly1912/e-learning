// Pages that show the Cloudflare Turnstile widget. The server gives them a CSP that allows Turnstile's script
// and frame (server/plugins/csp.ts). A page keeps the CSP of the document it was loaded with, so moving to one
// of these pages must be a full page load, never client-side navigation: the router does that for every
// link and navigateTo (needsFullLoad in ad-pages.ts), and a redirect while a page first loads asks for it (`external`).
// Settings is not one: it links to /verify-email to resend the link, so moving to settings stays client-side.

export const TURNSTILE_PAGES = new Set(["/sign-in", "/sign-up", "/reset-password", "/verify-email", "/become-an-author"]);

/** True if `path` ("/verify-email?returnTo=/") is a Turnstile page, so a link or redirect to it must load the page fully. */
export function isTurnstilePage(path: string) {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  return TURNSTILE_PAGES.has(pathname);
}

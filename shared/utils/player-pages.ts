import { isTurnstilePage } from "./turnstile-pages";

// The lesson player pages (/learn/<course slug>/<lesson id>). The server gives them a CSP that also allows the
// YouTube and Vimeo players (server/plugins/csp.ts); every other page keeps frame-src 'none'. A page keeps the CSP
// of the document it was loaded with, so moving to a player page from any other page must be a full page load.

export const PLAYER_PAGE_PREFIX = "/learn/";

/** True if `path` is a lesson player page. */
export function isPlayerPage(path: string) {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  return pathname.startsWith(PLAYER_PAGE_PREFIX);
}

/** True if a link or redirect to `path` must load the page fully, because that page has its own CSP. */
export function needsFullPageLoad(path: string) {
  return isTurnstilePage(path) || isPlayerPage(path);
}

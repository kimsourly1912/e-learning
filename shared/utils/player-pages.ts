import { isPublicLessonPage } from "./lesson-pages";
import { isTurnstilePage } from "./turnstile-pages";

// The player pages: every lesson page (/courses/<course id>/<lesson id> and /learn/<course id>/<lesson id>, decision
// 0083) and the exam (/learn/<course id>/exam). The server gives them all one CSP that also allows the YouTube and Vimeo
// players (server/plugins/csp.ts); every other page keeps frame-src 'none'. A page keeps the CSP of the document it was
// loaded with, so a move to a player page from any other page is a full page load (needsFullLoad in ad-pages.ts), and a
// move between two player pages never is.

export const PLAYER_PAGE_PREFIX = "/learn/";

/** True if `path` is a lesson page or the exam, by its shape, whatever the ids. */
export function isPlayerPage(path: string) {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  return pathname.startsWith(PLAYER_PAGE_PREFIX) || isPublicLessonPage(pathname);
}

/** True if a link or redirect to `path` must load the page fully, because that page has its own CSP. */
export function needsFullPageLoad(path: string) {
  return isTurnstilePage(path) || isPlayerPage(path);
}

interface CrossesPlayerBoundaryOptions {
  from: string;
  to: string;
}

/**
 * True if a link from the page at `from` to `to` must load the page fully: one side is a player page (its own CSP)
 * and the other is not, such as the course page and a lesson.
 */
export function crossesPlayerBoundary(options: CrossesPlayerBoundaryOptions) {
  const { from, to } = options;
  return isPlayerPage(from) !== isPlayerPage(to);
}

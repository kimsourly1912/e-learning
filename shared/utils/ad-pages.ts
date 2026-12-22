import { isPublicLessonPage } from "./lesson-pages";

// The pages that may show ads (owner's decisions, Dec 12 and Dec 16, 2026): home, the catalog, a course page and a
// public document lesson page (/courses/<course>/<lesson>, M16). Never the player, a quiz or the exam (/learn/**), the
// verify page, the legal pages, or any signed-in page. A video or quiz lesson's /courses/ address is a 302 to the
// player, sent before any page renders, so no ad script ever loads for it.
// The server gives ad pages their own CSP, which AdSense needs (decision 0037). A page keeps the CSP of the document it
// was loaded with, and a loaded ad script keeps running across client-side navigation, so moving between an ad page and
// any other page must be a full page load, in both directions (app/plugins/ad-boundary.client.ts).

/** True if `path` ("/courses/sql?x=1") is a page that may show ads. */
export function isAdPage(path: string) {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  if (pathname === "/" || pathname === "/courses") return true;
  return /^\/courses\/[^/]+$/.test(pathname) || isPublicLessonPage(pathname);
}

interface CrossesAdBoundaryOptions {
  from: string;
  to: string;
}

/** True if going from `from` to `to` crosses between an ad page and a page without ads, so it must load fully. */
export function crossesAdBoundary(options: CrossesAdBoundaryOptions) {
  const { from, to } = options;
  return isAdPage(from) !== isAdPage(to);
}

const ADSENSE_CLIENT_RE = /^ca-pub-\d{16}$/;

/**
 * The AdSense publisher id ("ca-pub-" and 16 digits), or undefined when ads are off or the value is malformed. The
 * server (ad page CSP, /ads.txt) and the app (full page loads) use this one check, so they always agree on "ads on".
 */
export function adsenseClient(value: unknown) {
  return typeof value === "string" && ADSENSE_CLIENT_RE.test(value) ? value : undefined;
}

const ADSENSE_SLOT_RE = /^\d{10}$/;

/**
 * The id of the one responsive ad unit made in AdSense (10 digits), or undefined when none is set or it is malformed.
 * Without it the pages show no ad boxes, but the AdSense loader and the consent message still load.
 */
export function adsenseSlot(value: unknown) {
  return typeof value === "string" && ADSENSE_SLOT_RE.test(value) ? value : undefined;
}

export interface FullLoadCheck {
  /** The path the browser is on ("/courses/sql"). */
  from: string;
  /** The path it is going to. */
  to: string;
  /** The app's first navigation, right after the document loaded: the server already sent this page's CSP. */
  firstLoad: boolean;
  /** NUXT_PUBLIC_ADSENSE_CLIENT as the app reads it. */
  adsenseClient: unknown;
}

/**
 * True when the app must load `to` as a new document instead of moving there in the browser: ads are on and the move
 * crosses the ad page boundary. Otherwise a lesson, exam or signed-in page would keep the ad page CSP and the running
 * ad script (decision 0037).
 */
export function needsFullLoad(options: FullLoadCheck) {
  const { from, to, firstLoad } = options;
  if (firstLoad || !adsenseClient(options.adsenseClient)) return false;
  return crossesAdBoundary({ from, to });
}

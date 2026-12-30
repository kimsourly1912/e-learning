import { isPlayerPage } from "./player-pages";
import { isTurnstilePage } from "./turnstile-pages";

// The pages that may show ads (owner's decisions, Dec 12 and Dec 24, 2026): home, the catalog and a course page. Never a
// lesson page of any kind (/courses/<course>/<lesson>, /learn/**; decision 0083), the exam, the verify page, the legal
// pages, or any signed-in page.
// The server gives ad pages their own CSP, which AdSense needs (decision 0037). A page keeps the CSP of the document it
// was loaded with, and a loaded ad script keeps running across client-side navigation, so moving between an ad page and
// any other page must be a full page load, in both directions (app/plugins/ad-boundary.client.ts).

function pathOf(address: string) {
  return address.split(/[?#]/, 1)[0] ?? "";
}

/** True if `path` ("/courses/sql?x=1") is a page that may show ads. */
export function isAdPage(path: string) {
  const pathname = pathOf(path);
  if (pathname === "/" || pathname === "/courses") return true;
  return /^\/courses\/[^/]+$/.test(pathname);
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
 * True when the app must load `to` as a new document instead of moving there in the browser, because a page keeps the
 * CSP of the document it was loaded with:
 * - `to` is a player page and `from` is not, ads on or off: the kept CSP would block the videos (decision 0083).
 * - `to` is a Turnstile page and not the page the browser is on: the kept CSP would block the check (decision 0090).
 * - ads are on and the move crosses the ad page boundary: a lesson, exam or signed-in page would keep the ad page CSP
 *   and the running ad script (decision 0037).
 */
export function needsFullLoad(options: FullLoadCheck) {
  const { from, to, firstLoad } = options;
  if (firstLoad) return false;
  if (isPlayerPage(to) && !isPlayerPage(from)) return true;
  if (isTurnstilePage(to) && pathOf(to) !== pathOf(from)) return true;
  return adsenseClient(options.adsenseClient) !== undefined && crossesAdBoundary({ from, to });
}

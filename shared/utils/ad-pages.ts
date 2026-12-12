// The pages that may show ads (owner's decision, Dec 12, 2026): home, the catalog and a course page. Never a lesson,
// quiz or exam page (/learn/**), the verify page, the legal pages, or any signed-in page.
// The server gives ad pages their own CSP, which AdSense needs (decision 0037). A page keeps the CSP of the document it
// was loaded with, and a loaded ad script keeps running across client-side navigation, so moving between an ad page and
// any other page must be a full page load, in both directions.

/** True if `path` ("/courses/sql?x=1") is a page that may show ads. */
export function isAdPage(path: string) {
  const pathname = path.split(/[?#]/, 1)[0] ?? "";
  if (pathname === "/" || pathname === "/courses") return true;
  return /^\/courses\/[^/]+$/.test(pathname);
}

/** True if going from `from` to `to` crosses between an ad page and a page without ads, so it must load fully. */
export function crossesAdBoundary(from: string, to: string) {
  return isAdPage(from) !== isAdPage(to);
}

// /sitemap.xml and /robots.txt (M16, docs/markdown-lessons.md "SEO"). Pure: the routes pass in the site URL, the
// indexing switch and the pages. About 30 lines, so no sitemap module is needed.

export interface SitemapPage {
  /** A path on this site, starting with "/". */
  path: string;
  /** Last change, UTC milliseconds, or null. */
  lastModified: number | null;
}

function escapeXml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** The site URL without a trailing slash ("https://learn.angder.app"). */
function origin(siteUrl: string) {
  return siteUrl.replace(/\/+$/, "");
}

/** The sitemap XML (sitemaps.org 0.9) for these pages. */
export function sitemapXml(options: { siteUrl: string; pages: readonly SitemapPage[] }) {
  const { siteUrl, pages } = options;
  const urls = pages.map((page) => {
    const lastmod = page.lastModified === null ? "" : `<lastmod>${new Date(page.lastModified).toISOString()}</lastmod>`;
    return `<url><loc>${escapeXml(`${origin(siteUrl)}${page.path}`)}</loc>${lastmod}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

/**
 * /robots.txt. While indexing is off (NUXT_SEARCH_INDEXING unset: staging, and production before launch) the
 * `noindex` header on every response keeps the site out of search results; robots.txt must not block crawling then,
 * or a crawler could never read that header and might still list a linked address. So it only names no sitemap.
 * With indexing on, the author's pages and the API are left out and the sitemap is named. The player, exam and
 * signed-in pages stay crawlable for the same reason: they carry `noindex`, which a crawler reads only if it may fetch.
 */
export function robotsTxt(options: { siteUrl: string; searchIndexing: boolean }) {
  const { siteUrl, searchIndexing } = options;
  if (!searchIndexing) return "User-agent: *\nAllow: /\n";
  return `User-agent: *\nDisallow: /author/\nDisallow: /rpc/\nDisallow: /api/\n\nSitemap: ${origin(siteUrl)}/sitemap.xml\n`;
}

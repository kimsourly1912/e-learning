import { describe, expect, it } from "vitest";
import { robotsTxt, sitemapXml } from "#server/utils/sitemap";

describe("sitemap.xml", () => {
  it("lists absolute, escaped addresses with their last change", () => {
    const xml = sitemapXml({
      siteUrl: "https://learn.example/",
      pages: [{ path: "/", lastModified: null }, { path: "/courses/sql/a&b", lastModified: Date.parse("2026-12-16T00:00:00Z") }],
    });
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<url><loc>https://learn.example/</loc></url>");
    expect(xml).toContain("<url><loc>https://learn.example/courses/sql/a&amp;b</loc><lastmod>2026-12-16T00:00:00.000Z</lastmod></url>");
  });
});

describe("robots.txt", () => {
  it("names the sitemap only while indexing is on, and never blocks crawling while it is off", () => {
    expect(robotsTxt({ siteUrl: "https://learn.example", searchIndexing: false })).toBe("User-agent: *\nAllow: /\n");
    const on = robotsTxt({ siteUrl: "https://learn.example/", searchIndexing: true });
    expect(on).toContain("Sitemap: https://learn.example/sitemap.xml\n");
    expect(on).toContain("Disallow: /author/\n");
    expect(on).not.toMatch(/Disallow: \/(courses|learn)/);
  });
});

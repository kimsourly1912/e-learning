import { db } from "hub:db";
import { defineEventHandler, setResponseHeader } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { listSitemapEntries } from "#server/features/courses";
import { sitemapXml } from "#server/utils/sitemap";

// /sitemap.xml (M16): home, the catalog, published courses and their document lessons. Public, kept an hour.
export default defineEventHandler(async (event) => {
  const pages = await listSitemapEntries(db);
  setResponseHeader(event, "content-type", "application/xml; charset=utf-8");
  setResponseHeader(event, "cache-control", "public, max-age=3600");
  return sitemapXml({ siteUrl: useRuntimeConfig(event).public.siteUrl, pages });
});

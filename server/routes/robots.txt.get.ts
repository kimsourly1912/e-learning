import { defineEventHandler, setResponseHeader } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { robotsTxt } from "#server/utils/sitemap";
import { searchIndexingAllowed } from "#server/utils/site-config";

// /robots.txt (M16): names the sitemap once search indexing is on (server/utils/sitemap.ts says why it never blocks).
export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event);
  setResponseHeader(event, "content-type", "text/plain; charset=utf-8");
  setResponseHeader(event, "cache-control", "public, max-age=3600");
  return robotsTxt({ siteUrl: config.public.siteUrl, searchIndexing: searchIndexingAllowed(config.searchIndexing) });
});

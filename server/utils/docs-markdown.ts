import { setResponseHeaders } from "h3";
import type { H3Event } from "h3";
import { useRuntimeConfig } from "nitropack/runtime";
import { fillSiteUrl } from "#shared/docs-pages/fill";
import { DOCS_PAGES } from "#shared/docs-pages/pages";
import type { DocsPageId } from "#shared/docs-pages/pages";

// The Markdown version of a public docs page (decision 0074): the text `pnpm format:build` wrote, with the site's own
// address from its config, never from the request.

export interface DocsMarkdownOptions {
  event: H3Event;
  page: DocsPageId;
  /** The generated text, with the site placeholder. */
  markdown: string;
}

export function sendDocsMarkdown(options: DocsMarkdownOptions) {
  const { event, page, markdown } = options;
  const siteUrl = useRuntimeConfig(event).public.siteUrl;
  setResponseHeaders(event, {
    "content-type": "text/markdown; charset=utf-8",
    "cache-control": "public, max-age=60",
    "link": `<${siteUrl.replace(/\/+$/, "")}${DOCS_PAGES[page].path}>; rel="canonical"`,
  });
  return fillSiteUrl({ value: markdown, siteUrl });
}

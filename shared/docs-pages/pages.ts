// The public docs pages (decision 0074): their addresses, for the builder, the menu, the sitemap, llms.txt and the
// Markdown routes. The source of each is content/docs/<id>.md; `pnpm format:build` writes ./generated/.

/** Stands for the site's address in content/docs and the generated files. Replaced from NUXT_PUBLIC_SITE_URL when a page is served. */
export const DOCS_SITE_PLACEHOLDER = "https://site.invalid";

export const DOCS_PAGES = {
  index: { path: "/docs", markdownPath: "/docs.md", label: "Quick start" },
  automation: { path: "/docs/automation", markdownPath: "/docs/automation.md", label: "Automation" },
  api: { path: "/docs/api", markdownPath: "/docs/api.md", label: "API reference" },
  "ai-agents": { path: "/docs/ai-agents", markdownPath: "/docs/ai-agents.md", label: "AI agents" },
} as const;

export type DocsPageId = keyof typeof DOCS_PAGES;

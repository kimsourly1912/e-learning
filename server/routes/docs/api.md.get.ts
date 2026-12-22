import { defineEventHandler } from "h3";
import { sendDocsMarkdown } from "#server/utils/docs-markdown";
import text from "#shared/docs-pages/generated/api.text.json";

// /docs/api.md: the Markdown version of /docs/api.
export default defineEventHandler((event) => sendDocsMarkdown({ event, page: "api", markdown: text.markdown }));

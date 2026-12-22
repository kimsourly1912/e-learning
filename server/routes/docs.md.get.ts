import { defineEventHandler } from "h3";
import { sendDocsMarkdown } from "#server/utils/docs-markdown";
import text from "#shared/docs-pages/generated/index.text.json";

// /docs.md: the Markdown version of /docs.
export default defineEventHandler((event) => sendDocsMarkdown({ event, page: "index", markdown: text.markdown }));

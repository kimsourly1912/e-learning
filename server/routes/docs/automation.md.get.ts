import { defineEventHandler } from "h3";
import { sendDocsMarkdown } from "#server/utils/docs-markdown";
import text from "#shared/docs-pages/generated/automation.text.json";

// /docs/automation.md: the Markdown version of /docs/automation.
export default defineEventHandler((event) => sendDocsMarkdown({ event, page: "automation", markdown: text.markdown }));

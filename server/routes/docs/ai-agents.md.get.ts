import { defineEventHandler } from "h3";
import { sendDocsMarkdown } from "#server/utils/docs-markdown";
import text from "#shared/docs-pages/generated/ai-agents.text.json";

// /docs/ai-agents.md: the Markdown version of /docs/ai-agents.
export default defineEventHandler((event) => sendDocsMarkdown({ event, page: "ai-agents", markdown: text.markdown }));

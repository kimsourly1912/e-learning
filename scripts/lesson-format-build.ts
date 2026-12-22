// Writes the public lesson and course format files (M18, M19 and M22, decisions 0052, 0056 and 0058): `pnpm format:build`.
// Run it after changing the catalog (shared/documents/blocks/), the front matter or the problem codes, and commit the
// result; test/unit/lesson-format-files.test.ts fails while a committed file differs from a fresh build.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { buildAiFile } from "./ai-files.ts";
import { buildCourseFormatFiles } from "./course-format-files.ts";
import { buildDocsPages } from "./docs-pages.ts";
import { buildLessonFormatFiles } from "./lesson-format-files.ts";
import { productionCallsPerMinute, productionSiteUrl } from "./worker-config.ts";

const ROOT = resolve(import.meta.dirname, "..");
const siteUrl = productionSiteUrl();
const courseCallsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_COURSE_FORMAT" });
const apiCallsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_API" });
const files = {
  ...buildLessonFormatFiles({
    blocks: DOCUMENT_BLOCKS,
    siteUrl,
    callsPerMinutePerIp: productionCallsPerMinute({ name: "RATE_LIMIT_FORMAT" }),
    courseCallsPerMinutePerIp,
    apiCallsPerMinutePerIp,
  }),
  // The course format files (M19, decision 0056): the manifest, course.json's JSON Schema and the example folder, and the
  // course import API's skill (M22, decision 0058).
  ...buildCourseFormatFiles({ siteUrl, callsPerMinutePerIp: courseCallsPerMinutePerIp, apiCallsPerMinutePerIp }),
  // The page an AI follows to make a course and send it after Allow (M26, decision 0066).
  ...buildAiFile({
    blocks: DOCUMENT_BLOCKS,
    siteUrl,
    callsPerMinutePerIp: { check: courseCallsPerMinutePerIp, code: productionCallsPerMinute({ name: "RATE_LIMIT_DEVICE" }), upload: apiCallsPerMinutePerIp },
  }),
  // The public docs pages (decision 0074).
  ...await buildDocsPages({ apiCallsPerMinutePerIp, checkCallsPerMinutePerIp: courseCallsPerMinutePerIp }),
};
for (const [path, text] of Object.entries(files)) {
  const target = resolve(ROOT, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
  console.log(`wrote ${path}`);
}

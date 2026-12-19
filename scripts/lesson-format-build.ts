// Writes the public lesson and course format files (M18 and M19, decisions 0052 and 0056): `pnpm format:build`.
// Run it after changing the catalog (shared/documents/blocks/), the front matter or the problem codes, and commit the
// result; test/unit/lesson-format-files.test.ts fails while a committed file differs from a fresh build.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { buildCourseFormatFiles } from "./course-format-files.ts";
import { buildLessonFormatFiles } from "./lesson-format-files.ts";
import { productionCallsPerMinute, productionSiteUrl } from "./worker-config.ts";

const ROOT = resolve(import.meta.dirname, "..");
const siteUrl = productionSiteUrl();
const courseCallsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_COURSE_FORMAT" });
const files = {
  ...buildLessonFormatFiles({
    blocks: DOCUMENT_BLOCKS,
    siteUrl,
    callsPerMinutePerIp: productionCallsPerMinute({ name: "RATE_LIMIT_FORMAT" }),
    courseCallsPerMinutePerIp,
  }),
  // The course format files (M19, decision 0056): the manifest, course.json's JSON Schema and the example folder.
  ...buildCourseFormatFiles({ siteUrl, callsPerMinutePerIp: courseCallsPerMinutePerIp }),
};
for (const [path, text] of Object.entries(files)) {
  const target = resolve(ROOT, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
  console.log(`wrote ${path}`);
}

// Writes the public lesson format files from the block catalog (M18, decision 0052): `pnpm format:build`.
// Run it after changing the catalog (shared/documents/blocks/), the front matter or the problem codes, and commit the
// result; test/unit/lesson-format-files.test.ts fails while a committed file differs from a fresh build.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { buildLessonFormatFiles } from "./lesson-format-files.ts";
import { productionCallsPerMinute, productionSiteUrl } from "./worker-config.ts";

const ROOT = resolve(import.meta.dirname, "..");
const files = buildLessonFormatFiles({
  blocks: DOCUMENT_BLOCKS,
  siteUrl: productionSiteUrl(),
  callsPerMinutePerIp: productionCallsPerMinute({ name: "RATE_LIMIT_FORMAT" }),
});
for (const [path, text] of Object.entries(files)) {
  const target = resolve(ROOT, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
  console.log(`wrote ${path}`);
}

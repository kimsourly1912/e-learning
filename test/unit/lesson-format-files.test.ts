import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { LESSON_FORMAT_CHECK_MAX_BYTES, LESSON_FORMAT_CHECK_MAX_PROBLEMS, LESSON_PROBLEM_CODES } from "#shared/documents/lesson-file";
import { buildLessonFormatFiles, LESSON_FORMAT_FILES } from "../../scripts/lesson-format-files.ts";
import { productionCallsPerMinute, productionSiteUrl } from "../../scripts/worker-config.ts";

// The public lesson format files (M18) are made from the block catalog; a committed copy that differs from a fresh
// build means someone changed the catalog, the front matter or the codes without running `pnpm format:build`.

const ROOT = resolve(import.meta.dirname, "../..");
const siteUrl = productionSiteUrl();
const callsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_FORMAT" });
const courseCallsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_COURSE_FORMAT" });
const apiCallsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_API" });
const fresh = buildLessonFormatFiles({ blocks: DOCUMENT_BLOCKS, siteUrl, callsPerMinutePerIp, courseCallsPerMinutePerIp, apiCallsPerMinutePerIp });

describe("lesson format files", () => {
  it("builds every file", () => {
    expect(Object.keys(fresh).sort()).toEqual(Object.values(LESSON_FORMAT_FILES).sort());
  });

  it.each(Object.keys(fresh))("%s is committed as `pnpm format:build` writes it", (path) => {
    expect(readFileSync(resolve(ROOT, path), "utf8"), `run pnpm format:build: ${path} is out of date`).toBe(fresh[path]);
  });

  it("follows the catalog: without a block, the manifest, example and skill change", () => {
    const withoutTabs = buildLessonFormatFiles({
      blocks: DOCUMENT_BLOCKS.filter((block) => block.id !== "tabs"),
      siteUrl,
      callsPerMinutePerIp,
      courseCallsPerMinutePerIp,
      apiCallsPerMinutePerIp,
    });
    for (const path of [LESSON_FORMAT_FILES.manifest, LESSON_FORMAT_FILES.example, LESSON_FORMAT_FILES.skill]) {
      expect(withoutTabs[path], path).not.toBe(fresh[path]);
    }
  });

  it("states the check's limits as the route and production's rate limiter apply them", () => {
    const manifest = JSON.parse(fresh[LESSON_FORMAT_FILES.manifest]!) as { check: { limits: Record<string, number> } };
    expect(manifest.check.limits).toEqual({ requestBytes: LESSON_FORMAT_CHECK_MAX_BYTES, callsPerMinutePerIp: 20, maxProblems: LESSON_FORMAT_CHECK_MAX_PROBLEMS });
    expect(fresh[LESSON_FORMAT_FILES.llms]).toContain(`${callsPerMinutePerIp} calls a minute`);
  });

  it("the manifest lists every block, and every problem code with its fix", () => {
    const manifest = JSON.parse(fresh[LESSON_FORMAT_FILES.manifest]!) as { blocks: { id: string }[]; problems: { code: string; fix: string }[] };
    expect(manifest.blocks.map((block) => block.id)).toEqual(DOCUMENT_BLOCKS.map((block) => block.id));
    expect(manifest.problems.map((problem) => problem.code)).toEqual([...LESSON_PROBLEM_CODES]);
    for (const problem of manifest.problems) expect(problem.fix.length, problem.code).toBeGreaterThan(20);
    for (const code of LESSON_PROBLEM_CODES) expect(fresh[LESSON_FORMAT_FILES.skill], code).toContain(`\`${code}\``);
  });
});

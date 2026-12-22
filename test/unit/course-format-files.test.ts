import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COURSE_FILE_LIMITS, COURSE_FILE_PROBLEM_CODES, COURSE_FORMAT_CHECK_PATH } from "#shared/documents/course-file";
import { buildCourseFormatFiles, COURSE_FORMAT_FILES } from "../../scripts/course-format-files.ts";
import { LESSON_FORMAT_FILES, buildLessonFormatFiles } from "../../scripts/lesson-format-files.ts";
import { productionCallsPerMinute, productionSiteUrl } from "../../scripts/worker-config.ts";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { COURSE_API_SKILL_FILE } from "../../scripts/course-api-files.ts";
import { KEY_CALL_CODES } from "./key-call-codes";

// The public course format files (M19, decision 0056) are made from the course/v1 schema, limits and codes; a
// committed copy that differs from a fresh build means someone changed them without running `pnpm format:build`.

const ROOT = resolve(import.meta.dirname, "../..");
const siteUrl = productionSiteUrl();
const callsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_COURSE_FORMAT" });
const apiCallsPerMinutePerIp = productionCallsPerMinute({ name: "RATE_LIMIT_API" });
const fresh = buildCourseFormatFiles({ siteUrl, callsPerMinutePerIp, apiCallsPerMinutePerIp });

function filesUnder(folder: string): string[] {
  return readdirSync(resolve(ROOT, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(ROOT, resolve(entry.parentPath, entry.name)));
}

describe("course format files", () => {
  it("builds the manifest, the schema and the example folder, and nothing else sits in public/course-format", () => {
    expect(Object.keys(fresh)).toContain(COURSE_FORMAT_FILES.manifest);
    expect(Object.keys(fresh)).toContain(COURSE_FORMAT_FILES.schema);
    expect(filesUnder("public/course-format").sort()).toEqual(Object.keys(fresh).sort());
  });

  it.each(Object.keys(fresh))("%s is committed as `pnpm format:build` writes it", (path) => {
    const content = fresh[path]!;
    const committed = readFileSync(resolve(ROOT, path));
    const expected = typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
    expect(committed.equals(expected), `run pnpm format:build: ${path} is out of date`).toBe(true);
  });

  it("states the check's limits as the route and production's rate limiter apply them", () => {
    const manifest = JSON.parse(fresh[COURSE_FORMAT_FILES.manifest] as string) as { check: { url: string; limits: Record<string, number> } };
    expect(manifest.check.url).toBe(`${siteUrl}${COURSE_FORMAT_CHECK_PATH}`);
    expect(manifest.check.limits).toEqual({ requestBytes: COURSE_FILE_LIMITS.packageBytes, callsPerMinutePerIp: 5, maxProblems: COURSE_FILE_LIMITS.problems });
  });

  it("lists every course problem code with its fix, in the manifest and the skill", () => {
    const manifest = JSON.parse(fresh[COURSE_FORMAT_FILES.manifest] as string) as { problems: { code: string; fix: string }[] };
    expect(manifest.problems.map((problem) => problem.code)).toEqual([...COURSE_FILE_PROBLEM_CODES]);
    for (const problem of manifest.problems) expect(problem.fix.length, problem.code).toBeGreaterThan(20);
    const lessonFiles = buildLessonFormatFiles({ blocks: DOCUMENT_BLOCKS, siteUrl, callsPerMinutePerIp: 20, courseCallsPerMinutePerIp: callsPerMinutePerIp, apiCallsPerMinutePerIp });
    for (const code of COURSE_FILE_PROBLEM_CODES) expect(lessonFiles[LESSON_FORMAT_FILES.skill], code).toContain(`\`${code}\``);
    expect(lessonFiles[LESSON_FORMAT_FILES.llms]).toContain(`${siteUrl}${COURSE_FORMAT_CHECK_PATH} (no account, ${callsPerMinutePerIp} calls a minute)`);
  });

  it("says in SKILL.md what to do about every code a key call can return", () => {
    for (const code of KEY_CALL_CODES) expect(fresh[COURSE_API_SKILL_FILE], code).toContain(`\`${code}\``);
  });
});

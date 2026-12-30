import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { packCourseJson } from "#server/features/courses";
import { checkCoursePackage } from "#server/features/courses/course-import.service";
import { PNG_BYTES } from "#server/features/courses/tests/fixtures";
import { COURSE_FILE_PROBLEM_CODES } from "#shared/documents/course-file";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { LESSON_PROBLEM_CODES } from "#shared/documents/lesson-file";
import { AI_EXAMPLE, AI_FILE, buildAiFile } from "../../scripts/ai-files.ts";
import { productionCallsPerMinute, productionSiteUrl } from "../../scripts/worker-config.ts";

// /ai.md (M26, decision 0066) is made from the formats, their limits and codes, like the other format files.

const siteUrl = productionSiteUrl();
const text = buildAiFile({
  blocks: DOCUMENT_BLOCKS,
  siteUrl,
  callsPerMinutePerIp: {
    check: productionCallsPerMinute({ name: "RATE_LIMIT_COURSE_FORMAT" }),
    code: productionCallsPerMinute({ name: "RATE_LIMIT_DEVICE" }),
    upload: productionCallsPerMinute({ name: "RATE_LIMIT_API" }),
  },
})[AI_FILE]!;

describe("ai.md", () => {
  it("is committed as `pnpm format:build` writes it", () => {
    expect(readFileSync(resolve(import.meta.dirname, "../..", AI_FILE), "utf8"), `run pnpm format:build: ${AI_FILE} is out of date`).toBe(text);
  });

  it("names every answer an AI can get, and only this site's API", () => {
    const answers = [
      "authorization_pending", "slow_down", "access_denied", "expired_token", "invalid_request",
      "COURSE_FILE_INVALID", "VALIDATION_FAILED", "UPLOAD_TOKEN_INVALID", "FORBIDDEN", "VERSION_CONFLICT", "COURSE_NOT_DRAFT",
      "COURSE_ARCHIVED", "COURSE_HAS_LEARNERS", "CATEGORY_NOT_FOUND",
      "LENGTH_REQUIRED", "PAYLOAD_TOO_LARGE", "UNSUPPORTED_MEDIA_TYPE", "RATE_LIMITED", "TOO_MANY_OPEN_CODES", "INTERNAL", "UNAVAILABLE",
    ];
    for (const code of [...answers, ...COURSE_FILE_PROBLEM_CODES, ...LESSON_PROBLEM_CODES]) expect(text, code).toContain(`\`${code}\``);
    for (const [, origin] of text.matchAll(/(https?:\/\/[^/\s"`)]+)\/api\//g)) expect(origin).toBe(siteUrl);
    expect(text).toContain("5 new codes and 20 uploads a minute");
  });

  it("shows a course that passes the check", async () => {
    const bytes = await packCourseJson({
      bytes: new TextEncoder().encode(JSON.stringify(AI_EXAMPLE)),
      fetchLink: async () => new Response(new Uint8Array(PNG_BYTES)),
    });
    expect(await checkCoursePackage({ bytes })).toMatchObject({ ok: true, ignoredFiles: [] });
  });
});

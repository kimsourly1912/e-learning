import { afterEach, describe, expect, it, vi } from "vitest";
import { checkFailureMessage, checkLessonFile, fileBytes } from "~/features/lesson-format/utils/check-file";

afterEach(() => vi.unstubAllGlobals());

describe("checkLessonFile", () => {
  it("posts the file to the public check and returns its problems", async () => {
    const post = vi.fn().mockResolvedValue(Response.json({ ok: false, format: "lesson/v1", lesson: null, problems: [{ code: "FIELD_NOT_ALLOWED", element: "front-matter", detail: "author", line: 4 }], moreProblems: 2 }));
    vi.stubGlobal("fetch", post);
    const result = await checkLessonFile({ file: "x" });
    expect(post).toHaveBeenCalledWith("/api/lesson-format/v1/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: "x" }),
    });
    expect(result).toEqual({ ok: true, answer: { ok: false, problems: [{ code: "FIELD_NOT_ALLOWED", element: "front-matter", detail: "author", line: 4 }], moreProblems: 2 } });
  });

  it("turns a refusal into a message and never throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 429 })));
    expect(await checkLessonFile({ file: "x" })).toEqual({ ok: false, message: checkFailureMessage(429) });
    expect(checkFailureMessage(429)).toContain("Wait a minute");
  });

  it("refuses a file over 256 KB without calling the server, counting bytes not characters", async () => {
    const post = vi.fn();
    vi.stubGlobal("fetch", post);
    const result = await checkLessonFile({ file: "é".repeat(140_000) });
    expect(fileBytes("é")).toBe(2);
    expect(result.ok).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it("turns a network error into a message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    expect(await checkLessonFile({ file: "x" })).toEqual({ ok: false, message: checkFailureMessage(undefined) });
  });

  it("reports an answer it can't read instead of showing an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ unexpected: true })));
    expect((await checkLessonFile({ file: "x" })).ok).toBe(false);
  });
});

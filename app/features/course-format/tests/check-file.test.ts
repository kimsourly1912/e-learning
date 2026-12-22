import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkCourseFile, courseCheckFailureMessage } from "~/features/course-format/utils/check-file";

const post = vi.hoisted(() => vi.fn());
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", post);
});

const zip = (name = "course.zip", size = 20) => new File([new Uint8Array(size)], name, { type: "application/zip" });
const answer = { ok: true, format: "course/v1", course: { title: "Intro", sections: 2, lessons: 4, questions: 3, images: 2 }, problems: [], ignoredFiles: [] };

describe("checkCourseFile", () => {
  it("posts the zip itself as application/zip and returns the answer", async () => {
    post.mockResolvedValue(Response.json(answer));
    const file = zip();
    const result = await checkCourseFile({ file });
    expect(post).toHaveBeenCalledWith("/api/course-format/v1/check", { method: "POST", headers: { "content-type": "application/zip" }, body: file });
    expect(result).toEqual({ ok: true, answer });
  });

  it("doesn't send a file that isn't a .zip or is too large", async () => {
    expect(await checkCourseFile({ file: zip("course.md") })).toMatchObject({ ok: false, message: expect.stringContaining("not a .zip file") });
    expect(await checkCourseFile({ file: zip("big.zip", 10 * 1024 * 1024 + 1) })).toMatchObject({ ok: false, message: expect.stringContaining("larger than 10 MB") });
    expect(post).not.toHaveBeenCalled();
  });

  it("turns a refusal, an answer it can't read and a network error into a message", async () => {
    post.mockResolvedValueOnce(new Response("{}", { status: 429 }));
    expect(await checkCourseFile({ file: zip() })).toEqual({ ok: false, message: courseCheckFailureMessage(429) });
    post.mockResolvedValueOnce(Response.json({ nope: true }));
    expect(await checkCourseFile({ file: zip() })).toEqual({ ok: false, message: courseCheckFailureMessage(undefined) });
    post.mockRejectedValueOnce(new TypeError("offline"));
    expect(await checkCourseFile({ file: zip() })).toEqual({ ok: false, message: courseCheckFailureMessage(undefined) });
    expect(courseCheckFailureMessage(429)).toContain("Wait a minute");
  });
});

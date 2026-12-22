import { describe, expect, it } from "vitest";
import { checkLessonFile } from "#server/features/lesson-format";

interface LessonFileOptions {
  body: string;
  frontMatter?: string;
}

function lessonFile(options: LessonFileOptions) {
  const { body, frontMatter = "format: lesson/v1\ntitle: SELECT basics" } = options;
  return `---\n${frontMatter}\n---\n\n${body}`;
}

describe("checkLessonFile", () => {
  it("a valid file: ok, the front matter as read, no problems", async () => {
    expect(await checkLessonFile({ text: lessonFile({
      body: "## Intro\n\n::tip\nRead the table first.\n::\n",
      frontMatter: "format: lesson/v1\ntitle: SELECT basics\nminutes: 5",
    }) }))
      .toEqual({ ok: true, format: "lesson/v1", lesson: { format: "lesson/v1", title: "SELECT basics", minutes: 5 }, problems: [] });
  });

  it("lists front matter problems (with lines) and body problems together", async () => {
    const result = await checkLessonFile({
      text: lessonFile({
        body: "## Intro\n\n![A table](images/table.png)\n\n```python\nx\n```\n",
        frontMatter: "format: lesson/v1\ntitle: A\nauthor: Sam",
      }),
    });
    expect(result.ok).toBe(false);
    expect(result.lesson).toBeNull();
    expect(result.problems).toEqual([
      { code: "FIELD_NOT_ALLOWED", element: "front-matter", detail: "author", line: 4 },
      { code: "IMAGE_NOT_UPLOADED", element: "img", detail: "images/table.png" },
      { code: "CODE_LANGUAGE_NOT_ALLOWED", element: "pre", detail: "python" },
    ]);
  });

  it("a file with no front matter is checked as a body too", async () => {
    const result = await checkLessonFile({ text: "##### Too deep\n" });
    expect(result.problems.map((problem) => problem.code)).toEqual(["FORMAT_MISSING", "HEADING_LEVEL_NOT_ALLOWED"]);
  });

  it("a second front matter block in the body is refused", async () => {
    const result = await checkLessonFile({ text: lessonFile({ body: "---\nformat: lesson/v1\ntitle: B\n---\n\nText.\n" }) });
    expect(result.problems).toEqual([{ code: "FRONT_MATTER_IN_BODY", element: "front-matter" }]);
  });

  it("lists at most 50 problems and counts the rest", async () => {
    const body = Array.from({ length: 60 }, (_, index) => `![A chart](images/chart-${index}.png)`).join("\n\n");
    const result = await checkLessonFile({ text: lessonFile({
      body,
      frontMatter: "format: lesson/v1\ntitle: A\nauthor: Sam",
    }) });
    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(50);
    expect(result.problems[0]).toEqual({ code: "FIELD_NOT_ALLOWED", element: "front-matter", detail: "author", line: 4 });
    expect(result.moreProblems).toBe(11);
  });

  it("throws DOCUMENT_TOO_LARGE for a body past the document limit", async () => {
    await expect(checkLessonFile({ text: lessonFile({ body: "a".repeat(100_001) }) })).rejects.toMatchObject({ code: "DOCUMENT_TOO_LARGE", status: 400 });
  });
});

describe("checkCourseFile (M19)", () => {
  it("answers through the courses feature: ok for a valid course file, every problem for a broken one", async () => {
    const { checkCourseFile } = await import("#server/features/lesson-format");
    const { sampleZip, zipOf } = await import("#server/features/courses/tests/course-files");
    expect(await checkCourseFile({ bytes: sampleZip() })).toMatchObject({ ok: true, problems: [] });
    expect(await checkCourseFile({ bytes: zipOf({ "lessons/a.md": "x" }) })).toMatchObject({ ok: false, course: null, problems: [{ code: "MANIFEST_MISSING" }] });
  });
});

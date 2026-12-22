import { describe, expect, it } from "vitest";
import {
  closestName,
  COURSE_FILE_LIMITS,
  COURSE_FILE_PROBLEM_CODES,
  COURSE_PROBLEM_CODES,
  COURSE_PROBLEM_FIXES,
  courseProblemFix,
  limitIgnoredFiles,
  limitProblems,
  readCourseManifest,
} from "#shared/documents/course-file";
import { LESSON_PROBLEM_CODES, LESSON_PROBLEM_FIXES } from "#shared/documents/lesson-file";

const valid = {
  format: "course/v1",
  title: "Intro to SQL",
  sections: [
    {
      title: "Basics",
      lessons: [
        { type: "document", file: "lessons/a.md" },
        { type: "video", title: "First query", video: "https://youtu.be/dQw4w9WgXcQ", minutes: 8 },
        { type: "quiz", title: "Check yourself", minutes: 5, questions: [{ type: "true_false", prompt: "SELECT changes data.", correct: false }] },
      ],
      examQuestions: [{ type: "true_false", prompt: "SELECT reads rows.", correct: true }],
    },
  ],
};

function read(manifest: unknown) {
  return readCourseManifest({ text: typeof manifest === "string" ? manifest : JSON.stringify(manifest) });
}

function withSection(section: Record<string, unknown>) {
  return { ...valid, sections: [{ ...valid.sections[0], ...section }] };
}

describe("readCourseManifest", () => {
  it("reads a valid course.json; a quiz question's explanation may be left out", () => {
    const result = read(valid);
    expect(result.problems).toEqual([]);
    expect(result.manifest?.sections[0]?.lessons).toHaveLength(3);
  });

  it("refuses an unknown field and suggests the closest one", () => {
    const result = read(withSection({ lessons: [{ type: "video", tittle: "x", title: "First", video: "dQw4w9WgXcQ", minutes: 3 }] }));
    expect(result.problems).toEqual([{
      code: "FIELD_NOT_ALLOWED",
      file: "course.json",
      where: "Section 1 “Basics”, lesson 1 “First”",
      detail: "tittle",
      message: "Section 1 “Basics”, lesson 1 “First”: \"tittle\" isn't a field. Did you mean \"title\"?",
    }]);
  });

  it("refuses ids, slugs and status (every import is a new draft)", () => {
    const result = read({ ...valid, id: "x", slug: "intro", status: "published" });
    expect(result.problems.map((problem) => [problem.code, problem.detail])).toEqual([
      ["FIELD_NOT_ALLOWED", "id"],
      ["FIELD_NOT_ALLOWED", "slug"],
      ["FIELD_NOT_ALLOWED", "status"],
    ]);
  });

  it("refuses an explanation on an exam question", () => {
    const result = read(withSection({ examQuestions: [{ type: "true_false", prompt: "x?", correct: true, explanation: "no" }] }));
    expect(result.problems).toMatchObject([{ code: "FIELD_NOT_ALLOWED", detail: "explanation", where: "Section 1 “Basics”, exam question 1" }]);
  });

  it("names a missing field and a wrong value, by section, lesson and question number", () => {
    const result = read({
      ...valid,
      sections: [{
        title: "Basics",
        lessons: [{ type: "quiz", title: "Check yourself", minutes: 5, questions: [
          { type: "true_false", prompt: "ok?", correct: true },
          { type: "single", prompt: "Which?", choices: [{ text: "A", correct: true }, { text: "B", correct: true }] },
        ] }],
      }, { lessons: [] }],
    });
    expect(result.problems.map((problem) => problem.message)).toEqual([
      "Section 1 “Basics”, lesson 1 “Check yourself”, question 2: \"choices\": Mark exactly one choice correct.",
      "Section 2: \"title\" is missing.",
    ]);
  });

  it("refuses a video link that isn't YouTube or Vimeo, and a lesson type that doesn't exist", () => {
    const result = read(withSection({ lessons: [{ type: "video", title: "V", video: "https://example.com/v", minutes: 3 }, { type: "pdf", file: "a.pdf" }] }));
    expect(result.problems.map((problem) => problem.code)).toEqual(["FIELD_INVALID", "FIELD_INVALID"]);
    expect(result.problems[1]?.message).toBe("Section 1 “Basics”, lesson 2 “a.pdf”: \"type\" must be one of document, video, quiz.");
  });

  it("says when course.json isn't JSON, with the line", () => {
    const result = read("{\n  \"format\": \"course/v1\",\n  \"title\": \"x\"\n  \"sections\": []\n}");
    expect(result.problems).toMatchObject([{ code: "MANIFEST_INVALID", line: 4 }]);
    expect(read("[1]").problems).toMatchObject([{ code: "MANIFEST_INVALID" }]);
  });

  it("refuses another format", () => {
    expect(read({ ...valid, format: "course/v2" }).problems).toMatchObject([{ code: "FORMAT_UNSUPPORTED", detail: "course/v2" }]);
    expect(read({ ...valid, format: undefined }).problems).toMatchObject([{ code: "FIELD_MISSING", detail: "format" }]);
  });

  it("stops at the outline limits before the schema runs", () => {
    const lesson = { type: "video", title: "V", video: "dQw4w9WgXcQ", minutes: 1 };
    const sections = Array.from({ length: COURSE_FILE_LIMITS.sections + 1 }, () => ({ title: "S", lessons: [lesson] }));
    expect(read({ ...valid, sections }).problems).toMatchObject([{ code: "LIMIT_EXCEEDED", message: "The course has 51 sections. One import takes at most 50." }]);

    const many = Array.from({ length: COURSE_FILE_LIMITS.lessons + 1 }, () => lesson);
    expect(read(withSection({ lessons: many })).problems).toMatchObject([{ code: "LIMIT_EXCEEDED", message: "The course has 201 lessons. One import takes at most 200." }]);

    const question = { type: "true_false", prompt: "x?", correct: true };
    const quiz = { type: "quiz", title: "Q", minutes: 1, questions: Array.from({ length: COURSE_FILE_LIMITS.questionsPerQuiz + 1 }, () => question) };
    expect(read(withSection({ lessons: [quiz] })).problems).toMatchObject([{ code: "LIMIT_EXCEEDED", where: "Section 1 “Basics”, lesson 1 “Q”" }]);

    const exam = Array.from({ length: COURSE_FILE_LIMITS.questions + 1 }, () => question);
    expect(read(withSection({ examQuestions: exam })).problems).toMatchObject([{ code: "LIMIT_EXCEEDED", message: "The course has 1,002 questions. One import takes at most 1,000." }]);
  });

  it("needs at least one section; a section may have no lessons", () => {
    expect(read({ ...valid, sections: [] }).problems).toMatchObject([{ code: "FIELD_INVALID" }]);
    expect(read(withSection({ lessons: [] })).problems).toEqual([]);
  });
});

describe("limitIgnoredFiles", () => {
  it("lists at most 50 unused files and counts the rest", () => {
    const files = Array.from({ length: COURSE_FILE_LIMITS.ignoredFiles + 7 }, (_, index) => `images/${index}.png`);
    expect(limitIgnoredFiles(files)).toEqual({ ignoredFiles: files.slice(0, COURSE_FILE_LIMITS.ignoredFiles), moreIgnoredFiles: 7 });
    expect(limitIgnoredFiles(["README.md"])).toEqual({ ignoredFiles: ["README.md"] });
  });
});

describe("problem codes", () => {
  it("every course code has a fix sentence; lesson codes in a lesson file use the lesson fixes", () => {
    for (const code of COURSE_FILE_PROBLEM_CODES) expect(COURSE_PROBLEM_FIXES[code].length, code).toBeGreaterThan(20);
    expect(new Set(COURSE_PROBLEM_CODES).size).toBe(COURSE_PROBLEM_CODES.length);
    for (const code of LESSON_PROBLEM_CODES) expect(COURSE_PROBLEM_CODES).toContain(code);
    expect(courseProblemFix({ code: "FIELD_INVALID", file: "lessons/a.md" })).toBe(LESSON_PROBLEM_FIXES.FIELD_INVALID);
    expect(courseProblemFix({ code: "FIELD_INVALID", file: "course.json" })).toBe(COURSE_PROBLEM_FIXES.FIELD_INVALID);
    expect(courseProblemFix({ code: "IMAGE_ALT_MISSING", file: "lessons/a.md" })).toBe(LESSON_PROBLEM_FIXES.IMAGE_ALT_MISSING);
  });

  it("lists at most 50 problems and counts the rest", () => {
    const problems = Array.from({ length: 62 }, () => ({ code: "FIELD_INVALID" as const, message: "x" }));
    expect(limitProblems(problems)).toMatchObject({ moreProblems: 12 });
    expect(limitProblems(problems).problems).toHaveLength(50);
    expect(limitProblems(problems.slice(0, 3))).toEqual({ problems: problems.slice(0, 3) });
  });

  it("suggests a close field name, or none", () => {
    expect(closestName({ name: "tittle", candidates: ["title", "lessons"] })).toBe("title");
    expect(closestName({ name: "Title", candidates: ["title"] })).toBe("title");
    expect(closestName({ name: "exam", candidates: ["examQuestions"] })).toBe("examQuestions");
    expect(closestName({ name: "author", candidates: ["title", "lessons"] })).toBeNull();
  });
});

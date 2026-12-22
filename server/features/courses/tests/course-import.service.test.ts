import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { categories, courses, lessons, questions } from "#server/db/schema/courses";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { createCategory } from "#server/features/courses/categories.service";
import { checkCoursePackage, importCourse } from "#server/features/courses/course-import.service";
import { getCourseView } from "#server/features/courses/courses.service";
import { markdownImageKeys } from "#server/features/courses/document.rules";
import { deleteUnsavedUploads, findStoredFile } from "#server/features/courses/files.service";
import { UNSAVED_UPLOAD_KEEP_MS } from "#server/features/courses/files.rules";
import { decodeQuestion } from "#server/features/courses/questions.rules";
import { lessonFile, SAMPLE_MANIFEST, sampleFiles, sampleZip, zipOf } from "./course-files";
import type { FolderFiles } from "./course-files";
import { authorContext, errorOf, NOW, PNG_BYTES } from "./fixtures";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

interface ImportZipOptions {
  bytes: Uint8Array;
  files?: globalThis.FileStore;
}

function importZip(options: ImportZipOptions) {
  const { bytes, files = createMemoryFileStore().store } = options;
  return importCourse({ ...authorContext(db), files, bytes });
}

async function courseCount() {
  return (await db.select().from(courses).all()).length;
}

describe("importCourse", () => {
  it("creates a draft with its sections, lessons and questions in file order", async () => {
    const category = (await createCategory({ ...authorContext(db), input: { name: "Databases", slug: "databases" } }));
    const memory = createMemoryFileStore();
    const result = await importZip({ bytes: sampleZip(), files: memory.store });

    const course = await db.select().from(courses).where(eq(courses.id, result.courseId)).get();
    expect(course).toMatchObject({
      title: "Intro to SQL",
      summary: "Read and filter data with SELECT.",
      description: "A short course for beginners.",
      status: "draft",
      categoryId: category.id,
      examQuestionsPerTry: 10,
      // The file brings exam questions, so the exam is on (M21).
      examEnabled: true,
      // The content rows moved the version on; the answer is the version the file was saved at (decision 0072).
      version: result.version,
      fileVersion: result.version,
      publishedAt: null,
    });
    expect(course?.coverKey).toMatch(new RegExp(`^covers/${result.courseId}/[0-9a-f-]{36}\\.png$`));

    const view = await getCourseView({ db, actorId: "author-1", id: result.courseId });
    expect(view.sections.map((section) => [section.title, section.lessons.map((lesson) => [lesson.type, lesson.title, lesson.durationSeconds])])).toEqual([
      ["Getting started", [["document", "What is SQL?", 300], ["video", "Your first query", 480], ["quiz", "Check yourself", 300]]],
      ["Filtering", [["document", "WHERE", 420]]],
    ]);
    expect(view.examPoolSize).toBe(2);
    expect(result.notes).toEqual({ unmatchedCategory: null, publishProblems: ["EXAM_POOL_TOO_SMALL"], ignoredFiles: [] });

    const lessonRows = await db.select().from(lessons).where(eq(lessons.courseId, result.courseId)).all();
    const video = lessonRows.find((lesson) => lesson.type === "video")!;
    expect(video).toMatchObject({ videoSource: "youtube", videoRef: "dQw4w9WgXcQ" });
    const reading = lessonRows.find((lesson) => lesson.title === "What is SQL?")!;
    expect(reading.description).toBe("SQL reads and changes data in tables.");
  });

  it("leaves the exam off when the file has no exam questions, and the pool blocks nothing then (M21)", async () => {
    const manifest = {
      ...SAMPLE_MANIFEST,
      sections: SAMPLE_MANIFEST.sections.map((section) => ({ ...section, examQuestions: undefined })),
    };
    await createCategory({ ...authorContext(db), input: { name: "Databases", slug: "databases" } });
    const result = await importZip({ bytes: sampleZip(manifest) });
    expect(await db.select({ examEnabled: courses.examEnabled }).from(courses).where(eq(courses.id, result.courseId)).get()).toEqual({ examEnabled: false });
    expect(result.notes.publishProblems).toEqual([]);
  });

  it("stores questions exactly as the editor does: they decode back to the file's questions", async () => {
    const { courseId } = await importZip({ bytes: sampleZip() });
    const rows = await db.select().from(questions).where(eq(questions.courseId, courseId)).orderBy(asc(questions.pool), asc(questions.sortOrder)).all();
    const quiz = SAMPLE_MANIFEST.sections[0]!.lessons[2] as { questions: Record<string, unknown>[] };
    const exam = SAMPLE_MANIFEST.sections[0]!.examQuestions!;
    expect(rows.filter((row) => row.pool === "lesson").map(decodeQuestion)).toEqual(quiz.questions.map((question) => ({ explanation: null, ...question })));
    expect(rows.filter((row) => row.pool === "exam").map(decodeQuestion)).toEqual(exam.map((question) => ({ ...question, explanation: null })));
  });

  it("uploads a lesson's images under the new lesson id and rewrites the path in its text", async () => {
    const memory = createMemoryFileStore();
    const { courseId } = await importZip({ bytes: sampleZip(), files: memory.store });
    const reading = (await db.select().from(lessons).where(eq(lessons.courseId, courseId)).all()).find((lesson) => lesson.title === "What is SQL?")!;
    const keys = markdownImageKeys({ lessonId: reading.id, markdown: reading.documentBody });
    expect(keys).toHaveLength(1);
    expect(reading.documentBody).toContain(`![A table of three rows](/files/${keys[0]})`);
    expect(memory.files.has(keys[0]!)).toBe(true);
    // The file route serves it as this lesson's image (author only while a draft).
    const [, ownerId, fileName] = keys[0]!.split("/");
    expect(await findStoredFile({ db, folder: "lesson-images", ownerId: ownerId!, fileName: fileName! })).toMatchObject({ key: keys[0], isPublic: false });
    expect([...memory.files.keys()].filter((key) => key.startsWith("covers/"))).toHaveLength(1);
  });

  it("writes one audit row with the counts", async () => {
    const { courseId } = await importZip({ bytes: sampleZip() });
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.targetId, courseId)).all();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "course.import", actorId: "author-1", targetType: "course", requestId: "request-1", createdAt: NOW });
    expect(JSON.parse(audit[0]!.metadataJson)).toEqual({ via: "app", sections: 2, lessons: 4, questions: 4, images: 2, bytes: sampleZip().byteLength, ignoredFiles: 0 });
  });

  it("makes a new draft each time; no existing course changes", async () => {
    const first = await importZip({ bytes: sampleZip() });
    const second = await importZip({ bytes: sampleZip() });
    expect(first.courseId).not.toBe(second.courseId);
    expect(await courseCount()).toBe(2);
    expect((await getCourseView({ db, actorId: "author-1", id: first.courseId })).version).toBe(first.version);
  });

  it("leaves the category empty when none matches, and says so", async () => {
    await createCategory({ ...authorContext(db), input: { name: "Web", slug: "web" } });
    const { courseId, notes } = await importZip({ bytes: sampleZip() });
    expect((await getCourseView({ db, actorId: "author-1", id: courseId })).categoryId).toBeNull();
    expect(notes.unmatchedCategory).toBe("databases");
    expect(notes.publishProblems).toContain("CATEGORY_MISSING");
  });

  it("lists files the outline never names", async () => {
    const bytes = zipOf({ ...sampleFiles(), "images/unused.png": new Uint8Array([1]), "README.md": "hi" });
    expect((await importZip({ bytes })).notes.ignoredFiles).toEqual(["README.md", "images/unused.png"]);
  });

  it("refuses a lesson body with an image from outside the package, as a save does; nothing is saved", async () => {
    const files = sampleFiles();
    files["lessons/02-where.md"] = lessonFile({ title: "WHERE", body: "![A chart](/files/lesson-images/00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.png)\n" });
    const memory = createMemoryFileStore();
    const error = await errorOf(importZip({ bytes: zipOf(files), files: memory.store }));
    expect(error).toMatchObject({ code: "COURSE_FILE_INVALID", status: 400 });
    expect(error.data?.problems).toMatchObject([{ code: "IMAGE_NOT_ALLOWED", file: "lessons/02-where.md", where: "Section 2 “Filtering”, lesson 1 “lessons/02-where.md”", element: "img" }]);
    expect(await courseCount()).toBe(0);
    expect(memory.files.size).toBe(0);
  });

  it("refuses the whole file for one bad question", async () => {
    const manifest = structuredClone(SAMPLE_MANIFEST) as { sections: { examQuestions?: unknown[] }[] };
    manifest.sections[0]!.examQuestions!.push({ type: "single", prompt: "Pick", choices: [{ text: "A", correct: true }, { text: "B", correct: true }] });
    const error = await errorOf(importZip({ bytes: sampleZip(manifest) }));
    expect(error.data?.problems).toMatchObject([{ code: "FIELD_INVALID", where: "Section 1 “Getting started”, exam question 3" }]);
    expect(await courseCount()).toBe(0);
  });

  it("lists the problems of every file in one answer", async () => {
    const files = sampleFiles();
    files["lessons/01-what-is-sql.md"] = lessonFile({ title: "What is SQL?", minutes: 0, body: "![A chart](../images/missing.png)\n" });
    files["images/cover.png"] = new TextEncoder().encode("GIF89a");
    delete files["lessons/02-where.md"];
    const error = await errorOf(importZip({ bytes: zipOf(files) }));
    const problems = error.data?.problems as { code: string; file?: string; detail?: string }[];
    expect(problems.map((problem) => [problem.code, problem.file, problem.detail])).toEqual([
      ["FIELD_MISSING", "lessons/01-what-is-sql.md", "minutes"],
      ["FILE_MISSING", "lessons/01-what-is-sql.md", "../images/missing.png"],
      ["FILE_MISSING", "course.json", "lessons/02-where.md"],
      ["IMAGE_INVALID", "images/cover.png", undefined],
    ]);
  });

  it("checks lesson files even when course.json has problems", async () => {
    const manifest = { ...structuredClone(SAMPLE_MANIFEST), titel: "x" };
    const files = sampleFiles(manifest);
    files["lessons/02-where.md"] = "no front matter";
    const error = await errorOf(importZip({ bytes: zipOf(files) }));
    expect((error.data?.problems as { code: string }[]).map((problem) => problem.code)).toEqual(["FIELD_NOT_ALLOWED", "FORMAT_MISSING"]);
  });

  it("refuses a file too large, not a zip, or without course.json", async () => {
    expect((await errorOf(importZip({ bytes: new Uint8Array(10 * 1024 * 1024 + 1) }))).data?.problems).toMatchObject([{ code: "PACKAGE_TOO_LARGE" }]);
    expect((await errorOf(importZip({ bytes: new TextEncoder().encode("hello") }))).data?.problems).toMatchObject([{ code: "PACKAGE_INVALID" }]);
    expect((await errorOf(importZip({ bytes: zipOf({ "lessons/a.md": "x" }) }))).data?.problems).toMatchObject([{ code: "MANIFEST_MISSING" }]);
  });

  it("refuses an image over 2 MB", async () => {
    const files = sampleFiles();
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    files["images/table.png"] = big;
    const error = await errorOf(importZip({ bytes: zipOf(files) }));
    expect(error.data?.problems).toMatchObject([{ code: "IMAGE_INVALID", file: "images/table.png" }]);
  });

  it("refuses a lesson file over 256 KB and a course.json over 512 KB", async () => {
    const files = sampleFiles();
    // 90,000 Khmer letters: under the 100,000-character body limit, but 3 bytes each.
    files["lessons/02-where.md"] = lessonFile({ title: "WHERE", body: "ក".repeat(90_000) });
    expect((await errorOf(importZip({ bytes: zipOf(files) }))).data?.problems).toMatchObject([
      { code: "LIMIT_EXCEEDED", file: "lessons/02-where.md", message: expect.stringContaining("A lesson file is at most 256 KB") },
    ]);

    const big = { ...structuredClone(SAMPLE_MANIFEST), description: "x".repeat(512 * 1024) };
    expect((await errorOf(importZip({ bytes: sampleZip(big) }))).data?.problems).toMatchObject([{ code: "LIMIT_EXCEEDED", file: "course.json" }]);
  });

  it("refuses more than 100 different images, and more than 300 image uses", async () => {
    const images = (count: number, offset = 0) => Array.from({ length: count }, (_, index) => `![Image ${index}](../images/${index + offset}.png)`).join("\n\n");
    const many = sampleFiles();
    for (let index = 0; index < 101; index += 1) many[`images/${index}.png`] = PNG_BYTES;
    many["lessons/02-where.md"] = lessonFile({ title: "WHERE", body: images(101) });
    expect((await errorOf(importZip({ bytes: zipOf(many) }))).data?.problems).toMatchObject([{ code: "LIMIT_EXCEEDED", message: "The course uses 103 images. One import takes at most 100." }]);

    const manifest = structuredClone(SAMPLE_MANIFEST) as { sections: { lessons: unknown[] }[] };
    const uses = sampleFiles();
    for (let index = 0; index < 80; index += 1) uses[`images/${index}.png`] = PNG_BYTES;
    for (let lesson = 0; lesson < 4; lesson += 1) {
      uses[`lessons/u${lesson}.md`] = lessonFile({ title: `U${lesson}`, body: images(80) });
      manifest.sections[1]!.lessons.push({ type: "document", file: `lessons/u${lesson}.md` });
    }
    uses["course.json"] = JSON.stringify(manifest);
    expect((await errorOf(importZip({ bytes: zipOf(uses) }))).data?.problems).toMatchObject([{ code: "LIMIT_EXCEEDED", message: expect.stringContaining("322 times") }]);
  });

  it("a category deleted between the match and the batch: 404 CATEGORY_NOT_FOUND, nothing saved", async () => {
    await createCategory({ ...authorContext(db), input: { name: "Databases", slug: "databases" } });
    const memory = createMemoryFileStore();
    const racing = new Proxy(db, {
      get: (target, key) => (key === "batch"
        ? async (statements: Parameters<Db["batch"]>[0]) => {
          await target.delete(categories);
          return target.batch(statements);
        }
        : Reflect.get(target, key)),
    });
    expect(await errorOf(importCourse({ ...authorContext(racing), files: memory.store, bytes: sampleZip() }))).toMatchObject({ code: "CATEGORY_NOT_FOUND" });
    expect(await courseCount()).toBe(0);
    expect(memory.files.size).toBe(0);
  });

  it("a failed batch saves nothing and deletes its uploads; the daily cleanup removes any it couldn't", async () => {
    const memory = createMemoryFileStore();
    const failing = new Proxy(db, { get: (target, key) => (key === "batch" ? () => Promise.reject(new Error("D1 down")) : Reflect.get(target, key)) });
    const failingDelete = { ...memory.store, delete: () => Promise.reject(new Error("R2 down")) };
    await expect(importCourse({ ...authorContext(failing), files: failingDelete, bytes: sampleZip() })).rejects.toThrow("D1 down");
    expect(await courseCount()).toBe(0);
    // Left over: the cover and the lesson image, which no row points at.
    expect([...memory.files.keys()].map((key) => key.split("/")[0]).sort()).toEqual(["covers", "lesson-images"]);
    const later = Date.now() + UNSAVED_UPLOAD_KEEP_MS + 1;
    expect(await deleteUnsavedUploads({ db, files: memory.store, now: later })).toBe(2);
    expect(memory.files.size).toBe(0);

    // With R2 deletes working, the import removes its own uploads at once.
    const second = createMemoryFileStore();
    await expect(importCourse({ ...authorContext(failing), files: second.store, bytes: sampleZip() })).rejects.toThrow("D1 down");
    expect(second.files.size).toBe(0);
  });
});

describe("checkCoursePackage", () => {
  it("passes a valid file and says what an import would make", async () => {
    expect(await checkCoursePackage({ bytes: sampleZip() })).toEqual({
      ok: true,
      format: "course/v1",
      course: { title: "Intro to SQL", sections: 2, lessons: 4, questions: 4, images: 2 },
      problems: [],
      ignoredFiles: [],
    });
    expect(await courseCount()).toBe(0);
  });

  it("lists at most 50 problems and counts the rest", async () => {
    const manifest = structuredClone(SAMPLE_MANIFEST) as { sections: { examQuestions?: unknown[] }[] };
    manifest.sections[0]!.examQuestions = Array.from({ length: 60 }, () => ({ type: "true_false", prompt: "", correct: true }));
    const result = await checkCoursePackage({ bytes: sampleZip(manifest) });
    expect(result).toMatchObject({ ok: false, course: null, moreProblems: 10 });
    expect(result.problems).toHaveLength(50);
  });

  it("lists no unused files when the file has problems, as the walk stopped early", async () => {
    // course.json is not valid JSON, so it names no lesson, cover or image: every other file would look unused.
    const broken = zipOf({ ...sampleFiles(), "course.json": "{ not json" });
    expect(await checkCoursePackage({ bytes: broken })).toMatchObject({ ok: false, ignoredFiles: [] });

    // A lesson file is missing and a stray file is present: the problem is reported, the stray file is not listed.
    const files: FolderFiles = { ...sampleFiles(), "README.md": "hi" };
    delete files["lessons/02-where.md"];
    const result = await checkCoursePackage({ bytes: zipOf(files) });
    expect(result.ok).toBe(false);
    expect(result.problems.length).toBeGreaterThan(0);
    expect(result.ignoredFiles).toEqual([]);
    expect(result.moreIgnoredFiles).toBeUndefined();
  });
});

import type { Client } from "@libsql/client";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { lessons } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { createTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { getCourseView } from "#server/features/courses/courses.service";
import {
  createLesson,
  getLesson,
  moveLesson,
  removeLesson,
  removeLessonPdf,
  reorderLessons,
  updateLesson,
  uploadLessonImage,
  uploadLessonPdf,
} from "#server/features/courses/lessons.service";
import { createSection, removeSection } from "#server/features/courses/sections.service";
import { authorContext, buildCourse, errorOf, fileOf, PDF_BYTES, PNG_BYTES } from "./fixtures";

let db: Db;
let client: Client;
/** For saves that add no image. */
const noFiles = createMemoryFileStore().store;

beforeEach(async () => {
  ({ db, client } = await createTestDb());
});

describe("creating lessons", () => {
  it("adds video, document and quiz lessons at the end of the section", async () => {
    const { courseId, sectionId } = await buildCourse(db);
    const quiz = await createLesson({ ...authorContext(db), input: { type: "quiz", sectionId, title: "Check", durationSeconds: 120 } });
    expect(quiz).toMatchObject({ type: "quiz", video: null, documentBody: null, pdfUrl: null, version: 1 });
    const view = await getCourseView({ db, id: courseId });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.type)).toEqual(["video", "document", "quiz"]);
  });

  it("a new document starts as an empty editor document", async () => {
    const { documentId } = await buildCourse(db);
    expect((await getLesson({ db, id: documentId })).documentBody).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  it("refuses a removed or missing section", async () => {
    const context = authorContext(db);
    const { courseId, sectionId } = await buildCourse(db);
    await createSection({ ...context, input: { courseId, title: "Second" } });
    await removeSection({ ...context, input: { id: sectionId, expectedVersion: 1 } });
    const error = await errorOf(createLesson({ ...context, input: { type: "quiz", sectionId, title: "Late", durationSeconds: 60 } }));
    expect(error).toMatchObject({ code: "SECTION_NOT_FOUND", status: 404 });
  });
});

describe("editing lessons", () => {
  it("saves a new video id and keeps the lesson id", async () => {
    const { videoId } = await buildCourse(db);
    const saved = await updateLesson({
      ...authorContext(db),
      files: noFiles,
      input: { id: videoId, expectedVersion: 1, title: "Welcome!", durationSeconds: 320, video: { source: "vimeo", ref: "76979871" } },
    });
    expect(saved).toMatchObject({ id: videoId, title: "Welcome!", durationSeconds: 320, video: { source: "vimeo", ref: "76979871" }, version: 2 });
  });

  it("a stale version gets 409 VERSION_CONFLICT", async () => {
    const context = authorContext(db);
    const { videoId } = await buildCourse(db);
    await updateLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, title: "A", durationSeconds: 300 } });
    const error = await errorOf(updateLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, title: "B", durationSeconds: 300 } }));
    expect(error).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: 2 } });
  });

  it("refuses fields of another lesson type", async () => {
    const context = authorContext(db);
    const { videoId, documentId } = await buildCourse(db);
    const body = await errorOf(updateLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, title: "A", durationSeconds: 1, documentBody: { type: "doc" } } }));
    expect(body).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT", status: 400 });
    const video = await errorOf(updateLesson({ ...context, files: noFiles, input: { id: documentId, expectedVersion: 1, title: "A", durationSeconds: 1, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } }));
    expect(video).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
  });

  it("strips a script from a document before saving it", async () => {
    const { documentId } = await buildCourse(db);
    const documentBody = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Hello" }] },
        { type: "script", content: [{ type: "text", text: "alert(1)" }] },
        { type: "paragraph", attrs: { onclick: "alert(1)" }, content: [{ type: "text", text: "<script>x</script>", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
      ],
    };
    const saved = await updateLesson({ ...authorContext(db), files: noFiles, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody } });
    expect(saved.documentBody).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Hello" }] },
        { type: "paragraph", content: [{ type: "text", text: "<script>x</script>" }] },
      ],
    });
    const [row] = await db.select().from(lessons).where(eq(lessons.id, documentId)).all();
    expect(row?.documentBody).not.toContain("script\"");
    expect(row?.documentBody).not.toContain("javascript");
    expect(row?.documentBody).not.toContain("onclick");
  });
});

describe("ordering and moving", () => {
  it("reorders with the section version and the exact live list", async () => {
    const context = authorContext(db);
    const { sectionId, videoId, documentId } = await buildCourse(db);
    const view = await reorderLessons({ ...context, input: { sectionId, expectedVersion: 1, lessonIds: [documentId, videoId] } });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.id)).toEqual([documentId, videoId]);
    expect(view.sections[0]?.version).toBe(2);
    const stale = await errorOf(reorderLessons({ ...context, input: { sectionId, expectedVersion: 1, lessonIds: [videoId, documentId] } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT" });
    const partial = await errorOf(reorderLessons({ ...context, input: { sectionId, expectedVersion: 2, lessonIds: [videoId] } }));
    expect(partial).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("moves a lesson to the end of another section of the same course", async () => {
    const context = authorContext(db);
    const { courseId, videoId } = await buildCourse(db);
    const withSecond = await createSection({ ...context, input: { courseId, title: "Second" } });
    const second = withSecond.sections[1]!;
    await createLesson({ ...context, input: { type: "quiz", sectionId: second.id, title: "Quiz", durationSeconds: 60 } });
    const view = await moveLesson({ ...context, input: { id: videoId, expectedVersion: 1, sectionId: second.id } });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Reading"]);
    expect(view.sections[1]?.lessons.map((lesson) => lesson.title)).toEqual(["Quiz", "Welcome"]);
  });

  it("refuses a move into another course's section or a removed one", async () => {
    const context = authorContext(db);
    const first = await buildCourse(db, "first");
    const other = await buildCourse(db, "other");
    const across = await errorOf(moveLesson({ ...context, input: { id: first.videoId, expectedVersion: 1, sectionId: other.sectionId } }));
    expect(across).toMatchObject({ code: "SECTION_NOT_FOUND" });

    const withSecond = await createSection({ ...context, input: { courseId: first.courseId, title: "Second" } });
    const second = withSecond.sections[1]!;
    await removeSection({ ...context, input: { id: second.id, expectedVersion: 1 } });
    const removed = await errorOf(moveLesson({ ...context, input: { id: first.videoId, expectedVersion: 1, sectionId: second.id } }));
    expect(removed).toMatchObject({ code: "SECTION_NOT_FOUND" });
  });
});

describe("removing lessons", () => {
  it("deletes a lesson nobody used and queues its PDF for deletion", async () => {
    const context = authorContext(db);
    const { courseId, documentId } = await buildCourse(db);
    const { store, files } = createMemoryFileStore();
    await uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 1, file: fileOf(PDF_BYTES, "a.pdf", "application/pdf") } });
    const view = await removeLesson({ ...context, input: { id: documentId, expectedVersion: 2 } });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Welcome"]);
    expect(await db.select().from(lessons).where(eq(lessons.id, documentId)).all()).toHaveLength(0);
    const queued = await db.select().from(outboxMessages).all();
    expect(queued.map((row) => JSON.parse(row.payloadJson))).toEqual([{ key: [...files.keys()][0] }]);
    expect((await getCourseView({ db, id: courseId })).sections[0]?.lessons).toHaveLength(1);
  });

  it("soft-removes a lesson a learner row points at, keeping its row", async () => {
    const context = authorContext(db);
    const { videoId } = await buildCourse(db);
    await client.execute("create table learner_ref (lesson_id text not null references lessons(id) on delete restrict)");
    await client.execute({ sql: "insert into learner_ref (lesson_id) values (?)", args: [videoId] });

    const view = await removeLesson({ ...context, input: { id: videoId, expectedVersion: 1 } });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Reading"]);
    const [row] = await db.select().from(lessons).where(eq(lessons.id, videoId)).all();
    expect(row?.removedAt).toBe(context.now);
    expect(await errorOf(getLesson({ db, id: videoId }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
  });
});

describe("lesson files", () => {
  it("attaches a PDF to a document only, checked by its bytes, and removes it", async () => {
    const context = authorContext(db);
    const { videoId, documentId } = await buildCourse(db);
    const { store } = createMemoryFileStore();
    const pdf = fileOf(PDF_BYTES, "a.pdf", "application/pdf");
    expect(await errorOf(uploadLessonPdf({ ...context, files: store, input: { id: videoId, expectedVersion: 1, file: pdf } }))).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
    const fake = fileOf(PNG_BYTES, "a.pdf", "application/pdf");
    expect(await errorOf(uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 1, file: fake } }))).toMatchObject({ code: "FILE_TYPE_NOT_ALLOWED" });

    const saved = await uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 1, file: pdf } });
    expect(saved.pdfUrl).toMatch(new RegExp(`^/files/lesson-pdfs/${documentId}/[0-9a-f-]{36}\\.pdf$`));
    const removed = await removeLessonPdf({ ...context, input: { id: documentId, expectedVersion: 2 } });
    expect(removed).toMatchObject({ pdfUrl: null, version: 3 });
  });

  it("stores a document image and keeps it only when the saved document points at this lesson's image", async () => {
    const context = authorContext(db);
    const { documentId, videoId } = await buildCourse(db);
    const { store } = createMemoryFileStore();
    const { src } = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf(PNG_BYTES, "a.png", "image/png") } });
    expect(src).toMatch(new RegExp(`^/files/lesson-images/${documentId}/[0-9a-f-]{36}\\.png$`));

    const documentBody = {
      type: "doc",
      content: [
        { type: "image", attrs: { src, alt: "Diagram" } },
        { type: "image", attrs: { src: "https://evil.example/x.png" } },
        { type: "image", attrs: { src: src.replace(documentId, videoId) } },
      ],
    };
    const saved = await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody } });
    expect(saved.documentBody).toEqual({ type: "doc", content: [{ type: "image", attrs: { src, alt: "Diagram", title: null } }] });
    expect(await errorOf(uploadLessonImage({ ...context, files: store, input: { id: videoId, file: fileOf(PNG_BYTES, "a.png", "image/png") } }))).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
  });

  it("queues an image for deletion once a saved document no longer shows it, and keeps the ones still shown", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse(db);
    const { store } = createMemoryFileStore();
    const first = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf(PNG_BYTES, "a.png", "image/png") } });
    const second = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf(PNG_BYTES, "b.png", "image/png") } });
    const image = (src: string) => ({ type: "image", attrs: { src } });
    const save = (expectedVersion: number, content: unknown[]) =>
      updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion, title: "Reading", durationSeconds: 600, documentBody: { type: "doc", content } } });

    await save(1, [image(first.src), image(second.src)]);
    expect(await db.select().from(outboxMessages).all()).toHaveLength(0);

    await save(2, [image(second.src)]);
    const queued = await db.select().from(outboxMessages).all();
    expect(queued.map((row) => JSON.parse(row.payloadJson))).toEqual([{ key: first.src.replace(/^\/files\//, "") }]);

    await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 3, title: "Renamed", durationSeconds: 600 } });
    expect(await db.select().from(outboxMessages).all()).toHaveLength(1);
  });

  it("refuses a save that adds an image no longer stored (409 IMAGE_MISSING), and checks only the images it adds", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse(db);
    const { store, files } = createMemoryFileStore();
    const kept = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf(PNG_BYTES, "a.png", "image/png") } });
    const swept = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf(PNG_BYTES, "b.png", "image/png") } });
    const image = (src: string) => ({ type: "image", attrs: { src } });
    const save = (expectedVersion: number, content: unknown[]) =>
      updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion, title: "Reading", durationSeconds: 600, documentBody: { type: "doc", content } } });

    await save(1, [image(kept.src)]);
    // The daily job removed the unsaved image while the editor stayed open (M13).
    files.delete(swept.src.replace(/^\/files\//, ""));
    expect(await errorOf(save(2, [image(kept.src), image(swept.src)]))).toMatchObject({ code: "IMAGE_MISSING", status: 409, data: { srcs: [swept.src] } });
    expect((await getLesson({ db, id: documentId })).version).toBe(2);

    // An image the saved document already shows isn't checked again: a text edit still saves.
    files.delete(kept.src.replace(/^\/files\//, ""));
    expect((await save(2, [image(kept.src), { type: "paragraph", content: [{ type: "text", text: "More" }] }])).version).toBe(3);
  });
});

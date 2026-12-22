import type { Client } from "@libsql/client";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { lessons } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { getCourseView } from "#server/features/courses/courses.service";
import {
  createLesson,
  exportLessonDocument,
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
import { parseLessonFile, secondsFromMinutes } from "#shared/documents/lesson-file";
import { authorContext, buildCourse, errorOf, fileOf, PDF_BYTES, PNG_BYTES } from "./fixtures";

let db: Db;
let client: Client;
/** For saves that add no image. */
const noFiles = createMemoryFileStore().store;

beforeEach(async () => {
  ({ db, client } = await createAuthorTestDb());
});

describe("creating lessons", () => {
  it("adds video, document and quiz lessons at the end of the section", async () => {
    const { courseId, sectionId } = await buildCourse({ db });
    const quiz = await createLesson({ ...authorContext(db), input: { type: "quiz", sectionId, title: "Check", durationSeconds: 120 } });
    expect(quiz).toMatchObject({ type: "quiz", video: null, documentBody: null, pdfUrl: null, version: 1 });
    const view = await getCourseView({ db, actorId: "author-1", id: courseId });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.type)).toEqual(["video", "document", "quiz"]);
  });

  it("a new document starts as empty Markdown; each lesson gets a hidden slug from its title, repeats allowed", async () => {
    const { documentId, sectionId } = await buildCourse({ db });
    expect(await getLesson({ db, actorId: "author-1", id: documentId })).toMatchObject({ documentBody: "", description: "" });
    const context = authorContext(db);
    const first = await createLesson({ ...context, input: { type: "quiz", sectionId, title: "Check: HTML!", durationSeconds: 60 } });
    const second = await createLesson({ ...context, input: { type: "quiz", sectionId, title: "Check  html", durationSeconds: 60 } });
    const khmer = await createLesson({ ...context, input: { type: "quiz", sectionId, title: "មេរៀន", durationSeconds: 60 } });
    expect([first.slug, second.slug, khmer.slug]).toEqual(["check-html", "check-html", "lesson"]);
  });

  it("two lessons with the same title in one course both save, on create and on rename (decision 0054)", async () => {
    const context = authorContext(db);
    const { sectionId, videoId } = await buildCourse({ db });
    const first = await createLesson({ ...context, input: { type: "document", sectionId, title: "Recap", durationSeconds: 60 } });
    const second = await createLesson({ ...context, input: { type: "document", sectionId, title: "Recap", durationSeconds: 60 } });
    expect([first.slug, second.slug]).toEqual(["recap", "recap"]);
    const renamed = await updateLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, title: "Recap", durationSeconds: 300 } });
    expect(renamed).toMatchObject({ title: "Recap", slug: "recap", version: 2 });
  });

  it("refuses a removed or missing section", async () => {
    const context = authorContext(db);
    const { courseId, sectionId } = await buildCourse({ db });
    await createSection({ ...context, input: { courseId, title: "Second" } });
    await removeSection({ ...context, input: { id: sectionId, expectedVersion: 1 } });
    const error = await errorOf(createLesson({ ...context, input: { type: "quiz", sectionId, title: "Late", durationSeconds: 60 } }));
    expect(error).toMatchObject({ code: "SECTION_NOT_FOUND", status: 404 });
  });
});

describe("editing lessons", () => {
  it("saves a new video id and keeps the lesson id", async () => {
    const { videoId } = await buildCourse({ db });
    const saved = await updateLesson({
      ...authorContext(db),
      files: noFiles,
      input: { id: videoId, expectedVersion: 1, title: "Welcome!", durationSeconds: 320, video: { source: "vimeo", ref: "76979871" } },
    });
    expect(saved).toMatchObject({ id: videoId, title: "Welcome!", durationSeconds: 320, video: { source: "vimeo", ref: "76979871" }, version: 2 });
  });

  it("a stale version gets 409 VERSION_CONFLICT", async () => {
    const context = authorContext(db);
    const { videoId } = await buildCourse({ db });
    await updateLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, title: "A", durationSeconds: 300 } });
    const error = await errorOf(updateLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, title: "B", durationSeconds: 300 } }));
    expect(error).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: 2 } });
  });

  it("refuses fields of another lesson type", async () => {
    const context = authorContext(db);
    const { videoId, documentId } = await buildCourse({ db });
    const body = await errorOf(updateLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, title: "A", durationSeconds: 1, documentBody: "Text" } }));
    expect(body).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT", status: 400 });
    const video = await errorOf(updateLesson({ ...context, files: noFiles, input: { id: documentId, expectedVersion: 1, title: "A", durationSeconds: 1, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } }));
    expect(video).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
  });

  it("refuses a document with anything not on the allowlist, listing every problem, and saves nothing", async () => {
    const { documentId } = await buildCourse({ db });
    const documentBody = "Hello\n\n::chart\n::\n\n[x](//evil.example)\n\n```python\nprint(1)\n```\n";
    const error = await errorOf(updateLesson({ ...authorContext(db), files: noFiles, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody } }));
    expect(error).toMatchObject({ code: "DOCUMENT_INVALID", status: 400 });
    expect((error as { data: { problems: { code: string }[] } }).data.problems.map((problem) => problem.code).sort()).toEqual([
      "CODE_LANGUAGE_NOT_ALLOWED", "ELEMENT_NOT_ALLOWED", "LINK_NOT_ALLOWED",
    ]);
    expect(await getLesson({ db, actorId: "author-1", id: documentId })).toMatchObject({ version: 1, documentBody: "" });
  });

  it("refuses a body over 100,000 characters with 400 DOCUMENT_TOO_LARGE", async () => {
    const { documentId } = await buildCourse({ db });
    const error = await errorOf(updateLesson({ ...authorContext(db), files: noFiles, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody: "a".repeat(100_001) } }));
    expect(error).toMatchObject({ code: "DOCUMENT_TOO_LARGE", status: 400 });
  });

  it("keeps raw HTML as text, stores the canonical Markdown (# becomes ##) and its render tree in R2", async () => {
    const { documentId } = await buildCourse({ db });
    const { store, files } = createMemoryFileStore();
    const saved = await updateLesson({
      ...authorContext(db),
      files: store,
      input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody: "# Title\n\n<script>alert(1)</script>\n\n```js\nlet a = 1;\n```\n" },
    });
    expect(saved.documentBody).toBe("## Title\n\n\\<script>alert(1)\\</script>\n\n```js\nlet a = 1;\n```\n");
    const stored = files.get(`lesson-documents/${documentId}/2.f2.json`);
    const tree = JSON.parse(new TextDecoder().decode(stored?.body)) as { format: number; nodes: unknown[] };
    expect(tree.format).toBe(2);
    expect(tree.nodes.slice(0, 2)).toEqual([["h2", { id: "section-title" }, "Title"], ["p", {}, "<script>alert(1)</script>"]]);
  });

  it("queues the old version's render tree for deletion on every save of a document", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse({ db });
    await updateLesson({ ...context, files: noFiles, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody: "One" } });
    await updateLesson({ ...context, files: noFiles, input: { id: documentId, expectedVersion: 2, title: "Renamed", durationSeconds: 600 } });
    const keys = (await db.select().from(outboxMessages).all()).map((row) => (JSON.parse(row.payloadJson) as { key: string }).key);
    expect(keys).toEqual([`lesson-documents/${documentId}/1.f2.json`, `lesson-documents/${documentId}/2.f2.json`]);
  });

  it("stores the tree again under the new version after a title, description or PDF save and a move, so no reader rebuilds it", async () => {
    const context = authorContext(db);
    const { courseId, documentId } = await buildCourse({ db });
    const { store, files } = createMemoryFileStore();
    const treeKey = (version: number) => `lesson-documents/${documentId}/${version}.f2.json`;
    const body = (key: string) => new TextDecoder().decode(files.get(key)?.body);
    await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody: "```js\nlet a = 1;\n```\n" } });
    const first = body(treeKey(2));
    expect(first).toContain("--shiki-light");

    await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 2, title: "Renamed", durationSeconds: 600 } });
    expect(body(treeKey(3))).toBe(first);
    await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 3, title: "Renamed", durationSeconds: 600, description: "New" } });
    expect(body(treeKey(4))).toBe(first);
    await uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 4, file: fileOf({
      bytes: PDF_BYTES,
      name: "a.pdf",
      type: "application/pdf",
    }) } });
    expect(body(treeKey(5))).toBe(first);
    await removeLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 5 } });
    expect(body(treeKey(6))).toBe(first);
    const withSecond = await createSection({ ...context, input: { courseId, title: "Second" } });
    await moveLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 6, sectionId: withSecond.sections[1]!.id } });
    expect(body(treeKey(7))).toBe(first);
  });

  it("keeps a lesson save working when the old tree is missing: it is rebuilt from the Markdown and stored", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse({ db });
    const { store, files } = createMemoryFileStore();
    await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody: "Text" } });
    files.delete(`lesson-documents/${documentId}/2.f2.json`);
    await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 2, title: "Renamed", durationSeconds: 600 } });
    expect(files.has(`lesson-documents/${documentId}/3.f2.json`)).toBe(true);
  });

  it("changes the description, and a new title rewrites the hidden slug in the same save", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse({ db });
    const saved = await updateLesson({ ...context, files: noFiles, input: { id: documentId, expectedVersion: 1, title: "Reading notes!", durationSeconds: 600, description: "What to read first." } });
    expect(saved).toMatchObject({ slug: "reading-notes", description: "What to read first.", version: 2 });
    const khmer = await updateLesson({ ...context, files: noFiles, input: { id: documentId, expectedVersion: 2, title: "មេរៀន", durationSeconds: 600 } });
    expect(khmer).toMatchObject({ slug: "lesson", description: "What to read first.", version: 3 });
  });
});

describe("ordering and moving", () => {
  it("reorders with the section version and the exact live list", async () => {
    const context = authorContext(db);
    const { sectionId, videoId, documentId } = await buildCourse({ db });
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
    const { courseId, videoId } = await buildCourse({ db });
    const withSecond = await createSection({ ...context, input: { courseId, title: "Second" } });
    const second = withSecond.sections[1]!;
    await createLesson({ ...context, input: { type: "quiz", sectionId: second.id, title: "Quiz", durationSeconds: 60 } });
    const view = await moveLesson({ ...context, files: noFiles, input: { id: videoId, expectedVersion: 1, sectionId: second.id } });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Reading"]);
    expect(view.sections[1]?.lessons.map((lesson) => lesson.title)).toEqual(["Quiz", "Welcome"]);
  });

  it("refuses a move into another course's section or a removed one", async () => {
    const context = authorContext(db);
    const first = await buildCourse({ db, title: "first" });
    const other = await buildCourse({ db, title: "other" });
    const across = await errorOf(moveLesson({ ...context, files: noFiles, input: { id: first.videoId, expectedVersion: 1, sectionId: other.sectionId } }));
    expect(across).toMatchObject({ code: "SECTION_NOT_FOUND" });

    const withSecond = await createSection({ ...context, input: { courseId: first.courseId, title: "Second" } });
    const second = withSecond.sections[1]!;
    await removeSection({ ...context, input: { id: second.id, expectedVersion: 1 } });
    const removed = await errorOf(moveLesson({ ...context, files: noFiles, input: { id: first.videoId, expectedVersion: 1, sectionId: second.id } }));
    expect(removed).toMatchObject({ code: "SECTION_NOT_FOUND" });
  });
});

describe("removing lessons", () => {
  it("deletes a lesson nobody used and queues its PDF for deletion", async () => {
    const context = authorContext(db);
    const { courseId, documentId } = await buildCourse({ db });
    const { store, files } = createMemoryFileStore();
    await uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 1, file: fileOf({
      bytes: PDF_BYTES,
      name: "a.pdf",
      type: "application/pdf",
    }) } });
    const view = await removeLesson({ ...context, input: { id: documentId, expectedVersion: 2 } });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Welcome"]);
    expect(await db.select().from(lessons).where(eq(lessons.id, documentId)).all()).toHaveLength(0);
    const queued = await db.select().from(outboxMessages).all();
    // The PDF, and the render tree of the version that was deleted.
    expect(queued.map((row) => JSON.parse(row.payloadJson))).toEqual([
      { key: `lesson-documents/${documentId}/1.f2.json` },
      { key: [...files.keys()].find((key) => key.startsWith("lesson-pdfs/")) },
      { key: `lesson-documents/${documentId}/2.f2.json` },
    ]);
    expect((await getCourseView({ db, actorId: "author-1", id: courseId })).sections[0]?.lessons).toHaveLength(1);
  });

  it("soft-removes a lesson a learner row points at, keeping its row", async () => {
    const context = authorContext(db);
    const { videoId } = await buildCourse({ db });
    await client.execute("create table learner_ref (lesson_id text not null references lessons(id) on delete restrict)");
    await client.execute({ sql: "insert into learner_ref (lesson_id) values (?)", args: [videoId] });

    const view = await removeLesson({ ...context, input: { id: videoId, expectedVersion: 1 } });
    expect(view.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Reading"]);
    const [row] = await db.select().from(lessons).where(eq(lessons.id, videoId)).all();
    expect(row?.removedAt).toBe(context.now);
    expect(await errorOf(getLesson({ db, actorId: "author-1", id: videoId }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
  });
});

describe("lesson files", () => {
  it("attaches a PDF to a document only, checked by its bytes, and removes it", async () => {
    const context = authorContext(db);
    const { videoId, documentId } = await buildCourse({ db });
    const { store } = createMemoryFileStore();
    const pdf = fileOf({ bytes: PDF_BYTES, name: "a.pdf", type: "application/pdf" });
    expect(await errorOf(uploadLessonPdf({ ...context, files: store, input: { id: videoId, expectedVersion: 1, file: pdf } }))).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
    const fake = fileOf({ bytes: PNG_BYTES, name: "a.pdf", type: "application/pdf" });
    expect(await errorOf(uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 1, file: fake } }))).toMatchObject({ code: "FILE_TYPE_NOT_ALLOWED" });

    const saved = await uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 1, file: pdf } });
    expect(saved.pdfUrl).toMatch(new RegExp(`^/files/lesson-pdfs/${documentId}/[0-9a-f-]{36}\\.pdf$`));
    const removed = await removeLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 2 } });
    expect(removed).toMatchObject({ pdfUrl: null, version: 3 });
  });

  it("stores a document image and keeps it only when the saved document points at this lesson's image", async () => {
    const context = authorContext(db);
    const { documentId, videoId } = await buildCourse({ db });
    const { store } = createMemoryFileStore();
    const { src } = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } });
    expect(src).toMatch(new RegExp(`^/files/lesson-images/${documentId}/[0-9a-f-]{36}\\.png$`));

    const refused = await errorOf(updateLesson({
      ...context,
      files: store,
      input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody: `![Diagram](${src})\n\n![x](https://evil.example/x.png)\n\n![y](${src.replace(documentId, videoId)})\n` },
    }));
    expect(refused).toMatchObject({ code: "DOCUMENT_INVALID" });
    const saved = await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody: `![Diagram](${src})` } });
    expect(saved.documentBody).toBe(`![Diagram](${src})\n`);
    expect(await errorOf(uploadLessonImage({ ...context, files: store, input: { id: videoId, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } }))).toMatchObject({ code: "LESSON_FIELDS_DONT_FIT" });
  });

  it("queues an image for deletion once a saved document no longer shows it, and keeps the ones still shown", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse({ db });
    const { store } = createMemoryFileStore();
    const first = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } });
    const second = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf({
      bytes: PNG_BYTES,
      name: "b.png",
      type: "image/png",
    }) } });
    const image = (src: string) => `![An image](${src})`;
    const save = (expectedVersion: number, content: string[]) =>
      updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion, title: "Reading", durationSeconds: 600, documentBody: content.join("\n\n") } });
    const imageDeletes = async () => (await db.select().from(outboxMessages).all())
      .map((row) => JSON.parse(row.payloadJson) as { key: string })
      .filter((payload) => payload.key.startsWith("lesson-images/"));

    await save(1, [image(first.src), image(second.src)]);
    expect(await imageDeletes()).toHaveLength(0);

    await save(2, [image(second.src)]);
    expect(await imageDeletes()).toEqual([{ key: first.src.replace(/^\/files\//, "") }]);

    await updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion: 3, title: "Renamed", durationSeconds: 600 } });
    expect(await imageDeletes()).toHaveLength(1);
  });

  it("refuses a save that adds an image no longer stored (409 IMAGE_MISSING), and checks only the images it adds", async () => {
    const context = authorContext(db);
    const { documentId } = await buildCourse({ db });
    const { store, files } = createMemoryFileStore();
    const kept = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } });
    const swept = await uploadLessonImage({ ...context, files: store, input: { id: documentId, file: fileOf({
      bytes: PNG_BYTES,
      name: "b.png",
      type: "image/png",
    }) } });
    const image = (src: string) => `![An image](${src})`;
    const save = (expectedVersion: number, content: string[]) =>
      updateLesson({ ...context, files: store, input: { id: documentId, expectedVersion, title: "Reading", durationSeconds: 600, documentBody: content.join("\n\n") } });

    await save(1, [image(kept.src)]);
    // The daily job removed the unsaved image while the editor stayed open (M13).
    files.delete(swept.src.replace(/^\/files\//, ""));
    expect(await errorOf(save(2, [image(kept.src), image(swept.src)]))).toMatchObject({ code: "IMAGE_MISSING", status: 409, data: { srcs: [swept.src] } });
    expect((await getLesson({ db, actorId: "author-1", id: documentId })).version).toBe(2);

    // An image the saved document already shows isn't checked again: a text edit still saves.
    files.delete(kept.src.replace(/^\/files\//, ""));
    expect((await save(2, [image(kept.src), "More"])).version).toBe(3);
  });
});

describe("lesson files: export and import (M18)", () => {
  it("exports a document lesson as a lesson file that reads back to the same fields and body", async () => {
    const { documentId } = await buildCourse({ db });
    const documentBody = "## Intro\n\n::tip\nRead the table first.\n::\n\n- [ ] Try it\n";
    await updateLesson({
      ...authorContext(db),
      files: noFiles,
      input: { id: documentId, expectedVersion: 1, title: "Reading: \"SELECT\"", durationSeconds: 90, description: "Learn SELECT.", documentBody },
    });
    const exported = await exportLessonDocument({ db, actorId: "author-1", id: documentId });
    expect(exported).toMatchObject({ format: "lesson/v1", fileName: "reading-select.md", version: 2 });
    const parsed = await parseLessonFile({ text: exported.text });
    expect(parsed.problems).toEqual([]);
    expect(parsed.frontMatter).toEqual({
      format: "lesson/v1", title: "Reading: \"SELECT\"", description: "Learn SELECT.", minutes: 2, version: 2,
    });
    expect(parsed.body).toBe(documentBody);

    // Imported unchanged, it saves with the exported version and keeps the lesson's own seconds.
    const saved = await updateLesson({
      ...authorContext(db),
      files: noFiles,
      input: {
        id: documentId,
        expectedVersion: parsed.frontMatter!.version!,
        title: parsed.frontMatter!.title,
        durationSeconds: secondsFromMinutes({ minutes: parsed.frontMatter!.minutes!, currentSeconds: 90 }),
        documentBody: parsed.body,
      },
    });
    expect(saved).toMatchObject({ version: 3, durationSeconds: 90, documentBody });
  });

  it("an exported file saved after someone else's save gets 409 VERSION_CONFLICT", async () => {
    const { documentId } = await buildCourse({ db });
    const exported = await exportLessonDocument({ db, actorId: "author-1", id: documentId });
    await updateLesson({ ...authorContext(db), files: noFiles, input: { id: documentId, expectedVersion: 1, title: "Changed", durationSeconds: 600 } });
    const { frontMatter, body } = await parseLessonFile({ text: exported.text });
    const error = await errorOf(updateLesson({
      ...authorContext(db),
      files: noFiles,
      input: { id: documentId, expectedVersion: frontMatter!.version!, title: frontMatter!.title, durationSeconds: 600, documentBody: body },
    }));
    expect(error).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
  });

  it("a video or quiz lesson, a missing one and a removed one have no file: 404 LESSON_NOT_FOUND", async () => {
    const { videoId, documentId } = await buildCourse({ db });
    await db.update(lessons).set({ removedAt: 1 }).where(eq(lessons.id, documentId));
    for (const id of [videoId, documentId, "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9aff"]) {
      expect(await errorOf(exportLessonDocument({ db, actorId: "author-1", id })), id).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
    }
  });

  it("refuses a body that still starts with a lesson file's front matter, and saves nothing", async () => {
    const { documentId } = await buildCourse({ db });
    const documentBody = "---\nformat: lesson/v1\ntitle: Reading\n---\n\nText.\n";
    const error = await errorOf(updateLesson({ ...authorContext(db), files: noFiles, input: { id: documentId, expectedVersion: 1, title: "Reading", durationSeconds: 600, documentBody } }));
    expect(error).toMatchObject({ code: "DOCUMENT_INVALID", status: 400, data: { problems: [{ code: "FRONT_MATTER_IN_BODY", element: "front-matter" }] } });
    expect(await getLesson({ db, actorId: "author-1", id: documentId })).toMatchObject({ version: 1, documentBody: "" });
  });
});

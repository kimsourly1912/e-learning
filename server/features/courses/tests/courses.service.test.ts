import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { courses, lessons, sections } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { createCategory } from "#server/features/courses/categories.service";
import { createCourse, deleteCourse, getCourseView, listCourses, removeCourseCover, updateCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { findStoredFile } from "#server/features/courses/files.service";
import { uploadLessonPdf } from "#server/features/courses/lessons.service";
import { startCourseUpdate } from "#server/features/courses/course-updates.service";
import { authorContext, buildCourse, errorOf, fileOf, PDF_BYTES, PNG_BYTES } from "./fixtures";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

async function r2DeleteKeys() {
  const rows = await db.select().from(outboxMessages).where(eq(outboxMessages.kind, "r2_delete")).all();
  return rows.map((row) => (JSON.parse(row.payloadJson) as { key: string }).key).sort();
}

describe("courses", () => {
  it("creates a free draft with no category and lists it", async () => {
    const course = await createCourse({ ...authorContext(db), input: { title: "Intro to SQL" } });
    expect(course).toMatchObject({ status: "draft", accessType: "free", categoryId: null, coverUrl: null, version: 1, sections: [] });
    // The hidden slug comes from the title (decision 0054).
    expect(await listCourses({ db, actorId: "author-1" })).toEqual([expect.objectContaining({ id: course.id, slug: "intro-to-sql" })]);
  });

  it("two courses with the same title both save, on create and on update (slugs aren't unique, decision 0054)", async () => {
    const context = authorContext(db);
    const a = await createCourse({ ...context, input: { title: "Same title" } });
    const b = await createCourse({ ...context, input: { title: "Other" } });
    const c = await createCourse({ ...context, input: { title: "Same title" } });
    const renamed = await updateCourse({ ...context, input: { id: b.id, expectedVersion: 1, title: "Same title", summary: "", description: "", categoryId: null } });
    expect([a.slug, c.slug, renamed.slug]).toEqual(["same-title", "same-title", "same-title"]);
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
  });

  it("saves details with the loaded version; a second, older save gets 409 VERSION_CONFLICT", async () => {
    const context = authorContext(db);
    const category = await createCategory({ ...context, input: { name: "Data", slug: "data" } });
    const course = await createCourse({ ...context, input: { title: "SQL" } });
    const input = { id: course.id, expectedVersion: 1, title: "SQL basics", summary: "Short", description: "Long", categoryId: category.id };
    expect(await updateCourse({ ...context, input })).toMatchObject({ title: "SQL basics", categoryId: category.id, version: 2 });

    const stale = await errorOf(updateCourse({ ...context, input: { ...input, title: "From the old tab" } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: 2 } });
    expect((await getCourseView({ db, actorId: "author-1", id: course.id })).title).toBe("SQL basics");
  });

  it("refuses a category that doesn't exist", async () => {
    const course = await createCourse({ ...authorContext(db), input: { title: "SQL" } });
    const input = { id: course.id, expectedVersion: 1, title: "SQL", summary: "", description: "", categoryId: "0190a000-0000-7000-8000-000000000000" };
    expect(await errorOf(updateCourse({ ...authorContext(db), input }))).toMatchObject({ code: "CATEGORY_NOT_FOUND" });
  });

  it("a published course is edited only through an update (M23), which can't lose its category", async () => {
    const context = authorContext(db);
    const category = await createCategory({ ...context, input: { name: "Data", slug: "data" } });
    const course = await createCourse({ ...context, input: { title: "SQL" } });
    await db.update(courses).set({ status: "published", publishedAt: 1, categoryId: category.id }).where(eq(courses.id, course.id));
    const input = { id: course.id, expectedVersion: 1, title: "SQL", summary: "", description: "", categoryId: null };
    expect(await errorOf(updateCourse({ ...context, input }))).toMatchObject({ code: "UPDATE_NOT_STARTED", status: 409 });
    const started = await startCourseUpdate({ ...context, input: { courseId: course.id, expectedVersion: 1 } });
    expect(await errorOf(updateCourse({ ...context, input: { ...input, expectedVersion: started.version } }))).toMatchObject({ code: "CATEGORY_REQUIRED", status: 400 });
  });

  it("deleting a draft removes its sections and lessons and queues its files for deletion", async () => {
    const context = authorContext(db);
    const { courseId, documentId } = await buildCourse({ db });
    const { store, files } = createMemoryFileStore();
    const { version } = await getCourseView({ db, actorId: "author-1", id: courseId });
    await uploadCourseCover({ ...context, files: store, input: { id: courseId, expectedVersion: version, file: fileOf({
      bytes: PNG_BYTES,
      name: "c.png",
      type: "image/png",
    }) } });
    const lesson = await uploadLessonPdf({ ...context, files: store, input: { id: documentId, expectedVersion: 1, file: fileOf({
      bytes: PDF_BYTES,
      name: "a.pdf",
      type: "application/pdf",
    }) } });
    // The cover, the PDF and the document's tree carried over to version 2 by the PDF upload.
    expect(files.size).toBe(3);

    const latest = await getCourseView({ db, actorId: "author-1", id: courseId });
    await deleteCourse({ ...context, input: { id: courseId, expectedVersion: latest.version } });
    expect(await db.select().from(courses).all()).toHaveLength(0);
    expect(await db.select().from(sections).all()).toHaveLength(0);
    expect(await db.select().from(lessons).all()).toHaveLength(0);
    // Everything stored (the cover, the PDF, the current tree) and version 1's tree, queued when the PDF upload bumped it.
    expect(await r2DeleteKeys()).toEqual([...files.keys(), `lesson-documents/${documentId}/1.f2.json`].sort());
    expect(lesson.pdfUrl).toMatch(/^\/files\/lesson-pdfs\//);
    expect(context.afterCommit).toHaveBeenLastCalledWith(expect.arrayContaining([expect.any(String), expect.any(String)]));
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.targetId, courseId)).all();
    expect(audit.map((event) => event.action)).toContain("course.delete");
  });

  it("a course that has left draft can't be deleted before it is archived (409 INVALID_STATE); a stale version gets 409", async () => {
    const context = authorContext(db);
    const category = await createCategory({ ...context, input: { name: "Data", slug: "data" } });
    const course = await createCourse({ ...context, input: { title: "SQL" } });
    expect(await errorOf(deleteCourse({ ...context, input: { id: course.id, expectedVersion: 7 } }))).toMatchObject({ code: "VERSION_CONFLICT" });
    await db.update(courses).set({ status: "unpublished", publishedAt: 1, categoryId: category.id }).where(eq(courses.id, course.id));
    expect(await errorOf(deleteCourse({ ...context, input: { id: course.id, expectedVersion: 1 } }))).toMatchObject({ code: "INVALID_STATE", status: 409 });
    expect(await db.select().from(courses).all()).toHaveLength(1);
  });
});

describe("course covers", () => {
  it("stores a PNG by its bytes, serves only the current key, and queues the replaced one for deletion", async () => {
    const context = authorContext(db);
    const course = await createCourse({ ...context, input: { title: "SQL" } });
    const { store, files } = createMemoryFileStore();
    const first = await uploadCourseCover({ ...context, files: store, input: { id: course.id, expectedVersion: 1, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } });
    expect(first.coverUrl).toMatch(new RegExp(`^/files/covers/${course.id}/[0-9a-f-]{36}-3x2\\.png$`));
    const firstKey = first.coverUrl!.slice("/files/".length);
    expect(files.get(firstKey)?.contentType).toBe("image/png");

    const second = await uploadCourseCover({ ...context, files: store, input: { id: course.id, expectedVersion: 2, file: fileOf({
      bytes: PNG_BYTES,
      name: "b.png",
      type: "image/png",
    }) } });
    expect(await r2DeleteKeys()).toEqual([firstKey]);
    const [, , ownerId, fileName] = second.coverUrl!.split("/").slice(1);
    expect(await findStoredFile({ db, folder: "covers", ownerId: ownerId!, fileName: fileName! })).not.toBeNull();
    expect(await findStoredFile({ db, folder: "covers", ownerId: course.id, fileName: firstKey.split("/")[2]! })).toBeNull();

    const removed = await removeCourseCover({ ...context, input: { id: course.id, expectedVersion: 3 } });
    expect(removed.coverUrl).toBeNull();
    expect(await r2DeleteKeys()).toHaveLength(2);
  });

  it("refuses a file whose bytes aren't an allowed image, whatever its name and type say", async () => {
    const course = await createCourse({ ...authorContext(db), input: { title: "SQL" } });
    const { store, files } = createMemoryFileStore();
    const svg = fileOf({ bytes: new TextEncoder().encode("<svg onload=alert(1)>"), name: "x.png", type: "image/png" });
    const error = await errorOf(uploadCourseCover({ ...authorContext(db), files: store, input: { id: course.id, expectedVersion: 1, file: svg } }));
    expect(error).toMatchObject({ code: "FILE_TYPE_NOT_ALLOWED", status: 400 });
    expect(files.size).toBe(0);
  });

  it("a stale version is refused before anything is stored; a failed save deletes the new file again", async () => {
    const context = authorContext(db);
    const course = await createCourse({ ...context, input: { title: "SQL" } });
    const { store, files } = createMemoryFileStore();
    const stale = await errorOf(uploadCourseCover({ ...context, files: store, input: { id: course.id, expectedVersion: 2, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT" });
    expect(files.size).toBe(0);

    // Another tab saves between the read and the batch: the guard refuses and the put is undone.
    const racing = { ...store, put: async (key: string, body: Uint8Array, type: string) => {
      await store.put(key, body, type);
      await db.update(courses).set({ version: 5 }).where(eq(courses.id, course.id));
    } };
    const raced = await errorOf(uploadCourseCover({ ...context, files: racing, input: { id: course.id, expectedVersion: 1, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } }));
    expect(raced).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: 5 } });
    expect(files.size).toBe(0);
  });
});

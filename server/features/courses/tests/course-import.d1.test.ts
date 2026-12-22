import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { courses, lessons, questions, sections } from "#server/db/schema/courses";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { importCourse, replaceCourseFromFile } from "#server/features/courses/course-import.service";
import { deleteCourse, getCourseView } from "#server/features/courses/courses.service";
import { updateSection } from "#server/features/courses/sections.service";
import { COURSE_FILE_LIMITS } from "#shared/documents/course-file";
import { sampleZip } from "./course-files";
import { authorContext, errorOf } from "./fixtures";
import { largestCourseZip } from "./largest-course";

// The Worker's driver (M19, decision 0056): an import is one D1 batch of about 1,250 statements for the largest file
// allowed. D1 counts a batch as one query against the per-request limit and applies its other limits (100 KB of SQL,
// 100 bound values, 2 MB per row) to each statement, which these inserts stay under. Each row also moves the draft's version on by a trigger
// (decision 0072). This proves the largest import
// commits in one batch on local D1 (Miniflare) and records its time; memory and the batch's total size are confirmed
// on staging.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

interface CountOptions {
  table: typeof sections | typeof lessons | typeof questions;
  courseId: string;
}

async function count(options: CountOptions) {
  const { table, courseId } = options;
  const row = await db.select({ n: sql<number>`count(*)` }).from(table).where(eq(table.courseId, courseId)).get();
  return row?.n ?? 0;
}

describe("course import on local D1", () => {
  it("imports the sample course in file order", async () => {
    const { courseId } = await importCourse({ ...authorContext(db), files: createMemoryFileStore().store, bytes: sampleZip() });
    const view = await getCourseView({ db, actorId: "author-1", id: courseId });
    expect(view.sections.map((section) => section.lessons.map((lesson) => lesson.title))).toEqual([
      ["What is SQL?", "Your first query", "Check yourself"],
      ["WHERE"],
    ]);
  });

  it("answers the version the file was saved at, and refuses a replace sent with it after an edit (decision 0072)", async () => {
    const context = authorContext(db);
    const { store } = createMemoryFileStore();
    const { courseId, version } = await importCourse({ ...context, files: store, bytes: sampleZip() });
    const row = async () => (await db.select().from(courses).where(eq(courses.id, courseId)).get())!;
    expect(await row()).toMatchObject({ version, fileVersion: version });
    // One bump per inserted row, on top of version 1: D1 runs the triggers inside the batch.
    expect(version).toBe(1 + 2 + 4 + 4);

    const [section] = await db.select().from(sections).where(eq(sections.courseId, courseId)).all();
    await updateSection({ ...context, input: { id: section!.id, expectedVersion: section!.version, title: "Edited by hand" } });
    const replaceAt = (expectedVersion: number) => replaceCourseFromFile({ ...context, files: store, bytes: sampleZip(), courseId, expectedVersion, expectedUpdateId: null });
    expect(await errorOf(replaceAt(version))).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: version + 1 } });
    expect((await db.select().from(sections).where(eq(sections.id, section!.id)).get())?.title).toBe("Edited by hand");

    const replaced = await replaceAt(version + 1);
    expect(replaced.version).toBeGreaterThan(version + 1);
    expect(await row()).toMatchObject({ version: replaced.version, fileVersion: replaced.version });
    // Deleting the draft on D1: the cascade fires the delete triggers while its row goes.
    await deleteCourse({ ...context, input: { id: courseId, expectedVersion: replaced.version } });
    expect(await count({ table: questions, courseId })).toBe(0);
  });

  it("commits the largest allowed import in one batch", async () => {
    const files = createMemoryFileStore();
    const bytes = largestCourseZip();
    const started = performance.now();
    const { courseId } = await importCourse({ ...authorContext(db), files: files.store, bytes });
    const elapsed = Math.round(performance.now() - started);
    console.info(`largest import on local D1: ${elapsed} ms, zip ${bytes.byteLength} bytes`);

    expect(await db.select({ status: courses.status }).from(courses).where(eq(courses.id, courseId)).get()).toEqual({ status: "draft" });
    expect(await count({ table: sections, courseId })).toBe(COURSE_FILE_LIMITS.sections);
    expect(await count({ table: lessons, courseId })).toBe(COURSE_FILE_LIMITS.lessons);
    expect(await count({ table: questions, courseId })).toBe(COURSE_FILE_LIMITS.questions);
    expect(files.files.size).toBe(COURSE_FILE_LIMITS.imageUses);
    // A request has 30 s of CPU on Workers Paid; the import's wall time here includes Miniflare's round trips.
    expect(elapsed).toBeLessThan(30_000);
  }, 120_000);
});

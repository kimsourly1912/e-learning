import type { Client } from "@libsql/client";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { lessons, sections } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { createCourse, getCourseView } from "#server/features/courses/courses.service";
import { createSection, removeSection, reorderSections, updateSection } from "#server/features/courses/sections.service";
import { authorContext, buildCourse, errorOf } from "./fixtures";

let db: Db;
let client: Client;

beforeEach(async () => {
  ({ db, client } = await createTestDb());
});

/** Stands in for a learner table from a later milestone (lesson_progress): a restrict key on lessons. */
async function addLearnerRowFor(lessonId: string) {
  await client.execute("create table learner_ref (lesson_id text not null references lessons(id) on delete restrict)");
  await client.execute({ sql: "insert into learner_ref (lesson_id) values (?)", args: [lessonId] });
}

describe("sections", () => {
  it("adds sections at the end, in order", async () => {
    const context = authorContext(db);
    const course = await createCourse({ ...context, input: { title: "SQL", slug: "sql" } });
    await createSection({ ...context, input: { courseId: course.id, title: "One" } });
    const view = await createSection({ ...context, input: { courseId: course.id, title: "Two" } });
    expect(view.sections.map((section) => section.title)).toEqual(["One", "Two"]);
  });

  it("refuses a missing course", async () => {
    const error = await errorOf(createSection({ ...authorContext(db), input: { courseId: "0190a000-0000-7000-8000-000000000000", title: "X" } }));
    expect(error).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
  });

  it("a stale version gets 409 VERSION_CONFLICT", async () => {
    const context = authorContext(db);
    const { sectionId } = await buildCourse(db);
    await updateSection({ ...context, input: { id: sectionId, expectedVersion: 1, title: "New" } });
    const error = await errorOf(updateSection({ ...context, input: { id: sectionId, expectedVersion: 1, title: "Old tab" } }));
    expect(error).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: 2 } });
  });

  it("reorders with the course version and the exact live list", async () => {
    const context = authorContext(db);
    const course = await createCourse({ ...context, input: { title: "SQL", slug: "sql" } });
    await createSection({ ...context, input: { courseId: course.id, title: "A" } });
    await createSection({ ...context, input: { courseId: course.id, title: "B" } });
    const loaded = await createSection({ ...context, input: { courseId: course.id, title: "C" } });
    const [a, b, c] = loaded.sections.map((section) => section.id) as [string, string, string];

    const reordered = await reorderSections({ ...context, input: { courseId: course.id, expectedVersion: loaded.version, sectionIds: [c, a, b] } });
    expect(reordered.sections.map((section) => section.title)).toEqual(["C", "A", "B"]);
    expect(reordered.version).toBe(loaded.version + 1);

    // From an older tab: the course version moved on.
    const stale = await errorOf(reorderSections({ ...context, input: { courseId: course.id, expectedVersion: loaded.version, sectionIds: [a, b, c] } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    // A list missing a section, or naming one twice, is stale too.
    for (const sectionIds of [[a, b], [a, a, b], [a, b, c, "0190a000-0000-7000-8000-000000000000"]]) {
      const wrong = await errorOf(reorderSections({ ...context, input: { courseId: course.id, expectedVersion: reordered.version, sectionIds } }));
      expect(wrong).toMatchObject({ code: "VERSION_CONFLICT" });
    }
  });

  it("removes a section with its lessons by deleting them while no learner used them", async () => {
    const context = authorContext(db);
    const { courseId, sectionId } = await buildCourse(db);
    const view = await removeSection({ ...context, input: { id: sectionId, expectedVersion: 1 } });
    expect(view.sections).toEqual([]);
    expect(await db.select().from(sections).all()).toHaveLength(0);
    expect(await db.select().from(lessons).all()).toHaveLength(0);
    const [event] = await db.select().from(auditEvents).where(eq(auditEvents.action, "section.remove")).all();
    expect(JSON.parse(event!.metadataJson)).toEqual({ courseId, mode: "deleted" });
  });

  it("soft-removes the section and its lessons once a learner row points at one of them", async () => {
    const context = authorContext(db);
    const { courseId, sectionId, videoId, documentId } = await buildCourse(db);
    await addLearnerRowFor(videoId);

    const view = await removeSection({ ...context, input: { id: sectionId, expectedVersion: 1 } });
    expect(view.sections).toEqual([]);
    const [section] = await db.select().from(sections).all();
    expect(section?.removedAt).not.toBeNull();
    const rows = await db.select().from(lessons).all();
    expect(rows).toHaveLength(2);
    expect(rows.every((lesson) => lesson.removedAt !== null)).toBe(true);
    const [event] = await db.select().from(auditEvents).where(eq(auditEvents.action, "section.remove")).all();
    expect(JSON.parse(event!.metadataJson)).toEqual({ courseId, mode: "removed" });
    // Only the render tree of the document goes; the removed lessons keep their other files.
    const queued = (await db.select().from(outboxMessages).all()).map((row) => (JSON.parse(row.payloadJson) as { key: string }).key);
    expect(queued).toEqual([`lesson-documents/${documentId}/1.f2.json`]);
    // A removed section is gone for the author's edits too.
    expect(await errorOf(updateSection({ ...context, input: { id: sectionId, expectedVersion: 2, title: "X" } }))).toMatchObject({ code: "SECTION_NOT_FOUND" });
    expect((await getCourseView({ db, id: courseId })).sections).toEqual([]);
  });
});

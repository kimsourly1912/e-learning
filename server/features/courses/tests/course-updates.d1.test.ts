import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { user } from "#server/db/schema/auth";
import { courseUpdates, lessons, updateLessons, updateQuestions } from "#server/db/schema/courses";
import { courseProgress, lessonProgress } from "#server/db/schema/progress";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import { createMemoryFileStore } from "#server/testing/files";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { discardCourseUpdate, publishCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import { getCourseView, publishCourse } from "#server/features/courses/courses.service";
import { createLesson, removeLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { authorContext, buildPublishableCourse, errorOf, NOW, singleChoice } from "./fixtures";

// Private course updates on the Worker's driver (M23, decision 0059): the version and live-guard triggers, the cascade
// from course_updates (its child deletes fire the version triggers on a row being deleted), and a 200-lesson publish.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

async function publishedCourse(key: string) {
  const built = await buildPublishableCourse({ db, key });
  const live = await publishCourse({ ...authorContext(db), input: { id: built.courseId, expectedVersion: built.version } });
  return { ...built, liveVersion: live.version };
}

async function updateVersion(courseId: string) {
  return (await getCourseView({ db, actorId: "author-1", id: courseId })).version;
}

describe("course updates on local D1", () => {
  it("triggers: update rows move the version on, live writes are refused while open, the cascade on discard works", async () => {
    const course = await publishedCourse("d1-triggers");
    const context = authorContext(db);
    const started = await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: course.liveVersion } });
    // The copy itself moved the version: one bump per copied row (1 section, 2 lessons, 20 questions) on top of
    // its start just above the live version.
    expect(started.version).toBe(course.liveVersion + 1 + 1 + 2 + 20);
    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({ n: 50 }) } });
    expect(await updateVersion(course.courseId)).toBeGreaterThan(started.version);

    const refused = await errorOf(runBatch({ db, steps: [{ statement: db.update(lessons).set({ title: "x" }).where(eq(lessons.id, course.videoId)) }] }));
    expect(String(refused.message)).toMatch(/COURSE_UPDATE_OPEN/);
    // The service maps a live write the trigger refused to 409 (a draft edit racing a start can't happen: drafts have
    // no update; this is the safety net).

    const view = await discardCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: await updateVersion(course.courseId) } });
    expect(view.update).toBeNull();
    expect(await db.select().from(updateQuestions).where(eq(updateQuestions.courseId, course.courseId)).all()).toEqual([]);
    await runBatch({ db, steps: [{ statement: db.update(lessons).set({ title: "Welcome" }).where(eq(lessons.id, course.videoId)) }] });
  });

  it("publishes in one batch: ids kept, rows added and soft-removed, only changed versions moved on", async () => {
    const course = await publishedCourse("d1-publish");
    const context = authorContext(db);
    await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: course.liveVersion } });
    await updateLesson({ ...context, files: createMemoryFileStore().store, input: { id: course.documentId, expectedVersion: 1, title: "Reading, revised", durationSeconds: 600 } });
    await removeLesson({ ...context, input: { id: course.videoId, expectedVersion: 1 } });
    const added = await createLesson({ ...context, input: { type: "video", sectionId: course.sectionId, title: "Intro", durationSeconds: 60, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } });
    // A learner-side row pointing at the removed lesson: publish must soft-remove it, not delete it.
    await db.insert(user).values({ id: "d1-learner", name: "l", email: "d1-learner@example.com", createdAt: new Date(NOW), updatedAt: new Date(NOW) });
    await db.insert(courseProgress).values({ userId: "d1-learner", courseId: course.courseId, startedAt: NOW, lastActivityAt: NOW });
    await db.insert(lessonProgress).values({ userId: "d1-learner", courseId: course.courseId, lessonId: course.videoId, createdAt: NOW, updatedAt: NOW });

    const live = await publishCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: await updateVersion(course.courseId) } });
    expect(live).toMatchObject({ version: course.liveVersion + 1, update: null });
    const rows = await db.select().from(lessons).where(eq(lessons.courseId, course.courseId)).all();
    expect(rows.find((row) => row.id === course.documentId)).toMatchObject({ title: "Reading, revised", version: 2, removedAt: null });
    expect(rows.find((row) => row.id === course.videoId)).toMatchObject({ version: 2, removedAt: NOW });
    expect(rows.find((row) => row.id === added.id)).toMatchObject({ version: 1, removedAt: null });
    expect(await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, course.courseId)).all()).toEqual([]);
  });

  it("starts and publishes a 200-lesson course in time", async () => {
    const course = await publishedCourse("d1-large");
    const context = authorContext(db);
    const values = Array.from({ length: 198 }, (_, n) => ({
      id: crypto.randomUUID(), courseId: course.courseId, sectionId: course.sectionId, type: "document" as const, title: `Lesson ${n}`, slug: `lesson-${n}`,
      description: "", sortOrder: 10 + n, durationSeconds: 60, videoSource: null, videoRef: null, documentBody: `## Lesson ${n}\n\n${"Words. ".repeat(2000)}`, pdfKey: null, version: 1, createdAt: NOW, updatedAt: NOW,
    }));
    for (let i = 0; i < values.length; i += 6) await db.insert(lessons).values(values.slice(i, i + 6));

    const startAt = performance.now();
    await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: course.liveVersion } });
    const startMs = performance.now() - startAt;
    expect(await db.select({ n: sql<number>`count(*)` }).from(updateLessons).where(eq(updateLessons.courseId, course.courseId)).get()).toEqual({ n: 200 });
    await updateLesson({ ...context, files: createMemoryFileStore().store, input: { id: values[50]!.id, expectedVersion: 1, title: "Changed", durationSeconds: 60 } });

    const publishAt = performance.now();
    await publishCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: await updateVersion(course.courseId) } });
    const publishMs = performance.now() - publishAt;
    const changed = await db.select({ id: lessons.id }).from(lessons).where(sql`${lessons.courseId} = ${course.courseId} and ${lessons.version} > 1`).all();
    expect(changed.map((row) => row.id)).toEqual([values[50]!.id]);
    // Generous bounds for CI: the statements are set-based, so this is a handful of queries, not 200.
    expect(startMs).toBeLessThan(5_000);
    expect(publishMs).toBeLessThan(5_000);
  }, 60_000);
});

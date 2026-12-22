import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { user } from "#server/db/schema/auth";
import { courses, courseUpdates, lessons, questions, sections, updateLessons, updateQuestions, updateSections } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { courseProgress, lessonProgress } from "#server/db/schema/progress";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { getPublicCourse, getPublicLesson } from "#server/features/courses/catalog.service";
import { discardCourseUpdate, getCourseUpdate, publishCourseUpdate, reviewCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import { getCourseView, publishCourse, unpublishCourse, updateCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { documentTreeKey } from "#server/features/courses/document.rules";
import { deleteUnsavedUploads, findStoredFile } from "#server/features/courses/files.service";
import { createLesson, getLesson, moveLesson, removeLesson, removeLessonPdf, reorderLessons, updateLesson, uploadLessonImage, uploadLessonPdf } from "#server/features/courses/lessons.service";
import { createQuestion, getExamPool, getLessonQuiz, removeQuestion, updateQuestion } from "#server/features/courses/questions.service";
import { arrangeOutline, createSection, removeSection, reorderSections, updateSection } from "#server/features/courses/sections.service";
import { authorContext, buildPublishableCourse, errorOf, fileOf, NOW, PDF_BYTES, PNG_BYTES, singleChoice } from "./fixtures";

// Private updates of a published course (M23, decision 0059): start copies the live rows with their ids, every author
// edit writes the update while learners read the live course, and publish applies it in one batch (ids, progress and
// unchanged versions kept), or discard throws it away.

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

const noCount = async () => 0;

/** A published course: one section with a video, a document and 20 exam questions, the exam on at 10 per try. */
async function publishedCourse(key = "live") {
  const context = authorContext(db);
  const built = await buildPublishableCourse({ db, key });
  const live = await publishCourse({ ...context, input: { id: built.courseId, expectedVersion: built.version } });
  return { ...built, liveVersion: live.version };
}

async function start(courseId: string) {
  const { liveVersion } = await getCourseView({ db, actorId: "author-1", id: courseId });
  return startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: liveVersion } });
}

async function updateVersion(courseId: string) {
  return (await getCourseView({ db, actorId: "author-1", id: courseId })).version;
}

interface PublishOptions {
  courseId: string;
  context?: { afterCommit: import("vitest").Mock<(outboxIds: string[]) => void>; db: Db; actorId: string; requestId: string; now: number; };
}

async function publish(options: PublishOptions) {
  const { courseId, context = authorContext(db) } = options;
  return publishCourseUpdate({ ...context, input: { courseId, expectedVersion: await updateVersion(courseId) } });
}

/** Every live row of the course, removed ones too, sorted: what a learner's reads come from. */
async function liveRows(courseId: string) {
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  return {
    course: await db.select().from(courses).where(eq(courses.id, courseId)).get(),
    sections: (await db.select().from(sections).where(eq(sections.courseId, courseId)).all()).sort(byId),
    lessons: (await db.select().from(lessons).where(eq(lessons.courseId, courseId)).all()).sort(byId),
    questions: (await db.select().from(questions).where(eq(questions.courseId, courseId)).all()).sort(byId),
  };
}

async function r2DeleteKeys() {
  const rows = await db.select().from(outboxMessages).where(eq(outboxMessages.kind, "r2_delete")).all();
  return rows.map((row) => (JSON.parse(row.payloadJson) as { key: string }).key).sort();
}

async function addLearner(options: { courseId: string; lessonId: string; userId?: string; completed?: boolean }) {
  const { courseId, lessonId, userId = "learner-1", completed = false } = options;
  await db.insert(user).values({ id: userId, name: "l", email: `${userId}@example.com`, createdAt: new Date(NOW), updatedAt: new Date(NOW) });
  await db.insert(courseProgress).values({ userId, courseId, startedAt: NOW, lastActivityAt: NOW, completedAt: completed ? NOW : null });
  await db.insert(lessonProgress).values({ userId, courseId, lessonId, createdAt: NOW, updatedAt: NOW });
}

describe("start", () => {
  it("copies the live sections, lessons and questions with their ids and versions; removed rows stay behind", async () => {
    const course = await publishedCourse();
    // A removed live question and a removed section (learner history pointed at them) must not come back.
    await db.update(questions).set({ removedAt: NOW }).where(eq(questions.id, course.questionIds[0]!));
    await db.insert(sections).values({ id: crypto.randomUUID(), courseId: course.courseId, title: "Gone", sortOrder: 5, version: 2, removedAt: NOW, createdAt: NOW, updatedAt: NOW });

    const view = await start(course.courseId);
    const live = await liveRows(course.courseId);
    const strip = <T extends { removedAt: number | null }>(rows: T[]) => rows.filter((row) => row.removedAt === null).map(({ removedAt: _r, ...rest }) => rest);
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect((await db.select().from(updateSections).all()).sort(byId)).toEqual(strip(live.sections));
    expect((await db.select().from(updateLessons).all()).sort(byId)).toEqual(strip(live.lessons));
    expect((await db.select().from(updateQuestions).all()).sort(byId)).toEqual(strip(live.questions));
    expect(await db.select().from(updateQuestions).where(eq(updateQuestions.id, course.questionIds[0]!)).get()).toBeUndefined();

    const update = await getCourseUpdate({ db, actorId: "author-1", courseId: course.courseId });
    expect(update).toMatchObject({ baseVersion: course.liveVersion, version: view.version });
    expect(view).toMatchObject({ liveVersion: course.liveVersion, update: { id: update.id, version: update.version }, status: "published" });
    const events = await db.select().from(auditEvents).where(eq(auditEvents.action, "courseUpdate.start")).all();
    expect(events).toHaveLength(1);
  });

  it("a second start is 409 UPDATE_ALREADY_OPEN; a stale live version 409 VERSION_CONFLICT; a draft 409 INVALID_STATE", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    expect(await errorOf(startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: course.liveVersion - 1 } })))
      .toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: course.liveVersion } });
    await start(course.courseId);
    expect(await errorOf(start(course.courseId))).toMatchObject({ code: "UPDATE_ALREADY_OPEN", status: 409 });

    const draft = await buildPublishableCourse({ db, key: "draft" });
    expect(await errorOf(startCourseUpdate({ ...context, input: { courseId: draft.courseId, expectedVersion: draft.version } })))
      .toMatchObject({ code: "INVALID_STATE", status: 409 });
    expect(await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, draft.courseId)).get()).toBeUndefined();
    expect(await errorOf(getCourseUpdate({ db, actorId: "author-1", courseId: draft.courseId }))).toMatchObject({ code: "UPDATE_NOT_FOUND", status: 404 });
  });

  it("a start racing another start or a live change: the batch guard refuses it, nothing is copied", async () => {
    const course = await publishedCourse();
    // The live course moved on between the read and the batch (the guard on version in the INSERT ... SELECT).
    const racing = new Proxy(db, {
      get: (target, key) => (key === "batch"
        ? async (statements: Parameters<Db["batch"]>[0]) => {
          await target.update(courses).set({ version: 99 }).where(eq(courses.id, course.courseId));
          return target.batch(statements);
        }
        : Reflect.get(target, key)),
    });
    expect(await errorOf(startCourseUpdate({ ...authorContext(racing), input: { courseId: course.courseId, expectedVersion: course.liveVersion } })))
      .toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: 99 } });
    expect(await db.select().from(updateLessons).all()).toEqual([]);
  });
});

describe("editing a course that has left draft", () => {
  it("without an update every author write is 409 UPDATE_NOT_STARTED and nothing changes", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    const files = createMemoryFileStore().store;
    const before = await liveRows(course.courseId);
    const view = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    const writes = [
      updateCourse({ ...context, input: { id: course.courseId, expectedVersion: view.version, title: "New", summary: "", description: "", categoryId: course.categoryId } }),
      uploadCourseCover({ ...context, files, input: { id: course.courseId, expectedVersion: view.version, file: fileOf({
        bytes: PNG_BYTES,
        name: "c.png",
        type: "image/png",
      }) } }),
      createSection({ ...context, input: { courseId: course.courseId, title: "More" } }),
      updateSection({ ...context, input: { id: course.sectionId, expectedVersion: 1, title: "Renamed" } }),
      reorderSections({ ...context, input: { courseId: course.courseId, expectedVersion: view.version, sectionIds: [course.sectionId] } }),
      createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Q", durationSeconds: 60 } }),
      updateLesson({ ...context, files, input: { id: course.documentId, expectedVersion: 1, title: "R", durationSeconds: 60 } }),
      removeLesson({ ...context, input: { id: course.videoId, expectedVersion: 1 } }),
      uploadLessonPdf({ ...context, files, input: { id: course.documentId, expectedVersion: 1, file: fileOf({
        bytes: PDF_BYTES,
        name: "a.pdf",
        type: "application/pdf",
      }) } }),
      uploadLessonImage({ ...context, files, input: { id: course.documentId, file: fileOf({
        bytes: PNG_BYTES,
        name: "a.png",
        type: "image/png",
      }) } }),
      createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({ n: 50 }) } }),
      updateQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1, question: singleChoice({
        n: 51,
      }) } }),
      removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } }),
    ];
    for (const write of writes) expect(await errorOf(write)).toMatchObject({ code: "UPDATE_NOT_STARTED", status: 409 });
    expect(await liveRows(course.courseId)).toEqual(before);
  });

  it("every author write goes to the update: the author reads it, the learner still reads the live course", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    const { store: files } = createMemoryFileStore();
    const before = await liveRows(course.courseId);
    await start(course.courseId);

    // Details, cover, sections, arrange, lessons, PDFs, images, documents, questions, exam settings.
    let view = await updateCourse({ ...context, input: { id: course.courseId, expectedVersion: await updateVersion(course.courseId), title: "SQL, revised", summary: "New", description: "", categoryId: course.categoryId, examQuestionsPerTry: 11 } });
    expect(view).toMatchObject({ title: "SQL, revised", examQuestionsPerTry: 11, liveVersion: course.liveVersion });
    await uploadCourseCover({ ...context, files, input: { id: course.courseId, expectedVersion: view.version, file: fileOf({
      bytes: PNG_BYTES,
      name: "c.png",
      type: "image/png",
    }) } });
    view = await createSection({ ...context, input: { courseId: course.courseId, title: "Joins" } });
    const joins = view.sections.find((section) => section.title === "Joins")!;
    await updateSection({ ...context, input: { id: joins.id, expectedVersion: joins.version, title: "Joins, explained" } });
    await reorderSections({ ...context, input: { courseId: course.courseId, expectedVersion: await updateVersion(course.courseId), sectionIds: [joins.id, course.sectionId] } });
    const scratch = (await createSection({ ...context, input: { courseId: course.courseId, title: "Scratch" } })).sections.find((section) => section.title === "Scratch")!;
    await removeSection({ ...context, input: { id: scratch.id, expectedVersion: scratch.version } });
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: joins.id, title: "Join quiz", durationSeconds: 60 } });
    await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({ n: 1 }) } });
    const { src } = await uploadLessonImage({ ...context, files, input: { id: course.documentId, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } });
    let doc = await getLesson({ db, actorId: "author-1", id: course.documentId });
    doc = await updateLesson({ ...context, files, input: { id: doc.id, expectedVersion: doc.version, title: "Reading", durationSeconds: 600, documentBody: `## New text\n\n![A](${src})` } });
    await uploadLessonPdf({ ...context, files, input: { id: doc.id, expectedVersion: doc.version, file: fileOf({
      bytes: PDF_BYTES,
      name: "a.pdf",
      type: "application/pdf",
    }) } });
    await moveLesson({ ...context, files, input: { id: course.videoId, expectedVersion: 1, sectionId: joins.id } });
    const pool = await getExamPool({ db, actorId: "author-1", courseId: course.courseId });
    expect(pool).toMatchObject({ minimumEnforced: false });
    await removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } });
    const changed = await updateQuestion({ ...context, input: { id: course.questionIds[1]!, expectedVersion: 1, question: singleChoice({
      n: 77,
    }) } });
    expect(changed.version).toBe(2);
    await arrangeOutline({
      ...context,
      input: { courseId: course.courseId, expectedVersion: await updateVersion(course.courseId), sections: [{ id: course.sectionId, lessonIds: [course.documentId] }, { id: joins.id, lessonIds: [quiz.id, course.videoId] }] },
    });

    // The author reads the update.
    view = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    expect(view).toMatchObject({ title: "SQL, revised", examPoolSize: 19, liveVersion: course.liveVersion });
    expect(view.sections.map((section) => section.title)).toEqual(["Basics", "Joins, explained"]);
    expect((await getLesson({ db, actorId: "author-1", id: course.documentId })).documentBody).toContain("New text");
    expect((await getLessonQuiz({ db, actorId: "author-1", lessonId: quiz.id })).questions).toHaveLength(1);

    // The live rows didn't move, and the learner's pages show the live course.
    expect(await liveRows(course.courseId)).toEqual(before);
    const page = await getPublicCourse({ db, id: course.courseId });
    expect(page).toMatchObject({ title: "Intro to SQL", sections: [{ title: "Basics" }] });
    const reading = await getPublicLesson({ db, files, courseId: course.courseId, lessonId: course.documentId });
    expect(JSON.stringify(reading)).not.toContain("New text");

    // Every edit was audited as an update edit; no R2 delete was queued (the live course may still use the old files).
    const edits = await db.select().from(auditEvents).where(sql`${auditEvents.metadataJson} like '%"update":true%'`).all();
    expect(edits.length).toBeGreaterThanOrEqual(10);
    expect(await r2DeleteKeys()).toEqual([]);
  });

  it("the database refuses a direct live write while an update is open (trigger), and lets the author's publish through", async () => {
    const course = await publishedCourse();
    await start(course.courseId);
    const writes = [
      db.update(sections).set({ title: "Sneaky" }).where(eq(sections.id, course.sectionId)),
      db.update(lessons).set({ title: "Sneaky" }).where(eq(lessons.id, course.videoId)),
      db.update(questions).set({ prompt: "Sneaky" }).where(eq(questions.id, course.questionIds[0]!)),
      db.insert(sections).values({ id: crypto.randomUUID(), courseId: course.courseId, title: "Sneaky", sortOrder: 9, version: 1, createdAt: NOW, updatedAt: NOW }),
    ];
    for (const statement of writes) {
      expect(String((await errorOf(runBatch({ db, steps: [{ statement }] }))).message)).toMatch(/COURSE_UPDATE_OPEN/);
    }
    expect((await db.select().from(lessons).where(eq(lessons.id, course.videoId)).get())?.title).toBe("Welcome");
    await publish({ courseId: course.courseId });
    // With the update gone, nothing blocks a live write (a draft's, or the next publish's).
    await runBatch({ db, steps: [{ statement: db.update(lessons).set({ title: "After" }).where(eq(lessons.id, course.videoId)) }] });
  });

  it("each change to the update's rows moves its version on (trigger), so a details save from an old page is refused", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    const started = await start(course.courseId);
    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({
      n: 40,
    }) } });
    const after = await getCourseUpdate({ db, actorId: "author-1", courseId: course.courseId });
    expect(after.version).toBeGreaterThan(started.version);
    const stale = { id: course.courseId, expectedVersion: started.version, title: "Old page", summary: "", description: "", categoryId: course.categoryId };
    expect(await errorOf(updateCourse({ ...context, input: stale }))).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: after.version } });
  });

  it("publishing or unpublishing the live course keeps an open update publishable (its base follows)", async () => {
    const course = await publishedCourse();
    await start(course.courseId);
    const down = await unpublishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: course.liveVersion } });
    expect(down).toMatchObject({ status: "unpublished", liveVersion: course.liveVersion + 1, update: { baseVersion: course.liveVersion + 1 } });
    expect(await publish({ courseId: course.courseId })).toMatchObject({ status: "unpublished", update: null, version: course.liveVersion + 2 });
  });
});

describe("publish", () => {
  it("keeps ids and learner progress, adds new rows, soft-removes the rest, and moves only changed rows' versions on", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    await addLearner({ courseId: course.courseId, lessonId: course.videoId });
    const before = await liveRows(course.courseId);
    await start(course.courseId);

    const doc = await getLesson({ db, actorId: "author-1", id: course.documentId });
    await updateLesson({ ...context, files: createMemoryFileStore().store, input: { id: doc.id, expectedVersion: doc.version, title: "Reading, revised", durationSeconds: 600 } });
    await removeLesson({ ...context, input: { id: course.videoId, expectedVersion: 1 } });
    const added = await createLesson({ ...context, input: { type: "video", sectionId: course.sectionId, title: "Intro", durationSeconds: 60, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } });
    const newQuestion = await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({
      n: 30,
    }) } });
    await removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } });

    const live = await publish({ courseId: course.courseId });
    expect(live).toMatchObject({ id: course.courseId, status: "published", version: course.liveVersion + 1, liveVersion: course.liveVersion + 1, update: null });
    const after = await liveRows(course.courseId);

    // The changed lesson keeps its id, takes the update's title, and its version moves on once.
    const reading = after.lessons.find((row) => row.id === course.documentId)!;
    expect(reading).toMatchObject({ title: "Reading, revised", version: 2, removedAt: null });
    // The removed lesson stays as a soft-removed row: the learner's progress row still points at it.
    expect(after.lessons.find((row) => row.id === course.videoId)).toMatchObject({ removedAt: NOW, version: 2 });
    expect(await db.select().from(lessonProgress).where(eq(lessonProgress.lessonId, course.videoId)).all()).toHaveLength(1);
    // New rows with the ids the update gave them, at version 1.
    expect(after.lessons.find((row) => row.id === added.id)).toMatchObject({ title: "Intro", version: 1, removedAt: null });
    expect(after.questions.find((row) => row.id === newQuestion.id)).toMatchObject({ version: 1, removedAt: null });
    // The removed question is soft-removed; the untouched ones are exactly as they were.
    expect(after.questions.find((row) => row.id === course.questionIds[0])).toMatchObject({ removedAt: NOW, version: 2 });
    const untouched = (rows: typeof after.questions) => rows.filter((row) => course.questionIds.slice(1).includes(row.id));
    expect(untouched(after.questions)).toEqual(untouched(before.questions));
    expect(after.sections).toEqual(before.sections);

    // The update is gone (rows too), the learner sees the new course, and the audit row counts the changes.
    expect(await db.select().from(courseUpdates).all()).toEqual([]);
    expect(await db.select().from(updateLessons).all()).toEqual([]);
    expect((await getPublicCourse({ db, id: course.courseId })).sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Reading, revised", "Intro"]);
    const event = await db.select().from(auditEvents).where(eq(auditEvents.action, "courseUpdate.publish")).get();
    expect(JSON.parse(event!.metadataJson)).toMatchObject({ lessonsAdded: 1, lessonsChanged: 1, lessonsRemoved: 1, questionsAdded: 1, questionsRemoved: 1, questionsChanged: 0 });
  });

  it("a stale review is 409 VERSION_CONFLICT and changes nothing; a failed readiness rule 409 COURSE_NOT_READY with the list", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    await start(course.courseId);
    const reviewed = await reviewCourseUpdate({ db, actorId: "author-1", courseId: course.courseId, countLearnersInProgress: noCount });
    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({
      n: 31,
    }) } });
    const before = await liveRows(course.courseId);
    expect(await errorOf(publishCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: reviewed.version } })))
      .toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    expect(await liveRows(course.courseId)).toEqual(before);

    for (const id of course.questionIds.slice(0, 2)) await removeQuestion({ ...context, input: { id, expectedVersion: 1 } });
    await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Empty", durationSeconds: 60 } });
    expect(await errorOf(publish({ courseId: course.courseId }))).toMatchObject({ code: "COURSE_NOT_READY", status: 409, data: { problems: ["QUIZ_WITHOUT_QUESTIONS", "EXAM_POOL_TOO_SMALL"] } });
    expect(await liveRows(course.courseId)).toEqual(before);
    expect(await db.select().from(courseUpdates).where(eq(courseUpdates.applying, 1)).all()).toEqual([]);
    expect(await r2DeleteKeys()).toEqual([]);
  });

  it("the SQL claim checks readiness and the version itself, so a race between the read and the batch changes nothing", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    await start(course.courseId);
    const before = await liveRows(course.courseId);
    // Between publish's checks and its batch, another tab empties the update's pool (bypassing the version check by
    // writing the rows directly; the trigger still moves the version, so restore it to isolate the readiness guard).
    const version = await updateVersion(course.courseId);
    const racing = new Proxy(db, {
      get: (target, key) => (key === "batch"
        ? async (statements: Parameters<Db["batch"]>[0]) => {
          await target.delete(updateQuestions).where(eq(updateQuestions.courseId, course.courseId));
          await target.update(courseUpdates).set({ version }).where(eq(courseUpdates.courseId, course.courseId));
          return target.batch(statements);
        }
        : Reflect.get(target, key)),
    });
    expect(await errorOf(publishCourseUpdate({ ...authorContext(racing), input: { courseId: course.courseId, expectedVersion: version } })))
      .toMatchObject({ code: "COURSE_NOT_READY", data: { problems: ["EXAM_POOL_TOO_SMALL"] } });
    expect(await liveRows(course.courseId)).toEqual(before);
    expect(context.afterCommit).not.toHaveBeenCalled();
  });

  it("the SQL claim checks the update's version and its base: an edit or a live change racing the batch changes nothing", async () => {
    const course = await publishedCourse();
    await start(course.courseId);
    const before = await liveRows(course.courseId);
    const version = await updateVersion(course.courseId);
    const racing = (change: (target: Db) => Promise<unknown>) => new Proxy(db, {
      get: (target, key) => (key === "batch"
        ? async (statements: Parameters<Db["batch"]>[0]) => {
          await change(target);
          return target.batch(statements);
        }
        : Reflect.get(target, key)),
    });
    const editedMeanwhile = racing((target) => target.update(courseUpdates).set({ version: version + 1 }).where(eq(courseUpdates.courseId, course.courseId)));
    expect(await errorOf(publishCourseUpdate({ ...authorContext(editedMeanwhile), input: { courseId: course.courseId, expectedVersion: version } })))
      .toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await liveRows(course.courseId)).toEqual(before);

    await db.update(courseUpdates).set({ version }).where(eq(courseUpdates.courseId, course.courseId));
    const liveMovedMeanwhile = racing((target) => target.update(courses).set({ version: course.liveVersion + 5 }).where(eq(courses.id, course.courseId)));
    expect(await errorOf(publishCourseUpdate({ ...authorContext(liveMovedMeanwhile), input: { courseId: course.courseId, expectedVersion: version } })))
      .toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await liveRows(course.courseId)).lessons).toEqual(before.lessons);
    expect(await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, course.courseId)).get()).toMatchObject({ applying: 0 });
  });

  it("an edit racing a publish or discard gets 409 UPDATE_NOT_STARTED and writes nothing", async () => {
    const course = await publishedCourse();
    await start(course.courseId);
    const before = await liveRows(course.courseId);
    const racing = new Proxy(db, {
      get: (target, key) => (key === "batch"
        ? async (statements: Parameters<Db["batch"]>[0]) => {
          await target.delete(courseUpdates).where(eq(courseUpdates.courseId, course.courseId));
          return target.batch(statements);
        }
        : Reflect.get(target, key)),
    });
    // A new section has no other guarded row: the open-update guard is what answers (not a foreign key's 404).
    expect(await errorOf(createSection({ ...authorContext(racing), input: { courseId: course.courseId, title: "Racing" } })))
      .toMatchObject({ code: "UPDATE_NOT_STARTED", status: 409 });
    expect(await db.select().from(updateSections).all()).toEqual([]);
    expect(await liveRows(course.courseId)).toEqual(before);
  });

  it("an update based on an older live version is refused (the live course changed under it)", async () => {
    const course = await publishedCourse();
    await start(course.courseId);
    await db.update(courseUpdates).set({ baseVersion: course.liveVersion - 1 }).where(eq(courseUpdates.courseId, course.courseId));
    expect(await errorOf(publish({ courseId: course.courseId }))).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("a move or reorder is published without moving versions on; a content change moves its row's version once", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    await start(course.courseId);
    const view = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    await reorderLessons({ ...context, input: { sectionId: course.sectionId, expectedVersion: view.sections[0]!.version, lessonIds: [course.documentId, course.videoId] } });
    await publish({ courseId: course.courseId });
    const rows = await db.select().from(lessons).where(eq(lessons.courseId, course.courseId)).all();
    expect(rows.sort((a, b) => a.sortOrder - b.sortOrder).map((row) => [row.id, row.version])).toEqual([[course.documentId, 1], [course.videoId, 1]]);
  });

  it("publishes a 200-lesson course in a fixed number of statements, only the changed rows moving on", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    // 199 more lessons straight into the live tables, as a large course published before.
    const values = Array.from({ length: 199 }, (_, n) => ({
      id: crypto.randomUUID(), courseId: course.courseId, sectionId: course.sectionId, type: "video" as const, title: `Lesson ${n}`, slug: `lesson-${n}`,
      description: "", sortOrder: 10 + n, durationSeconds: 60, videoSource: "youtube" as const, videoRef: "dQw4w9WgXcQ", documentBody: null, pdfKey: null, version: 1, createdAt: NOW, updatedAt: NOW,
    }));
    for (let i = 0; i < values.length; i += 20) await db.insert(lessons).values(values.slice(i, i + 20));
    await start(course.courseId);
    expect(await db.select({ n: sql<number>`count(*)` }).from(updateLessons).get()).toEqual({ n: 201 });
    const renamed = values[100]!;
    await updateLesson({ ...context, files: createMemoryFileStore().store, input: { id: renamed.id, expectedVersion: 1, title: "Renamed", durationSeconds: 60, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } });

    const batches: number[] = [];
    const counting = new Proxy(db, {
      get: (target, key) => (key === "batch"
        ? async (statements: Parameters<Db["batch"]>[0]) => {
          batches.push(statements.length);
          return target.batch(statements);
        }
        : Reflect.get(target, key)),
    });
    await publishCourseUpdate({ ...authorContext(counting), input: { courseId: course.courseId, expectedVersion: await updateVersion(course.courseId) } });
    // claim, course, 9 content statements, audit, delete, plus the batch guard's own statements: no per-row statement.
    expect(batches).toHaveLength(1);
    expect(batches[0]).toBeLessThan(30);
    const rows = await db.select().from(lessons).where(eq(lessons.courseId, course.courseId)).all();
    expect(rows.filter((row) => row.version !== 1).map((row) => row.id)).toEqual([renamed.id]);
  });
});

describe("review", () => {
  it("lists added, changed (field names) and removed items, the pool before and after, problems and learner warnings", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    await addLearner({ courseId: course.courseId, lessonId: course.videoId, userId: "in-progress" });
    await addLearner({ courseId: course.courseId, lessonId: course.videoId, userId: "finished", completed: true });
    await start(course.courseId);
    await updateCourse({ ...context, input: { id: course.courseId, expectedVersion: await updateVersion(course.courseId), title: "Renamed", summary: "", description: "", categoryId: course.categoryId } });
    const doc = await getLesson({ db, actorId: "author-1", id: course.documentId });
    await updateLesson({ ...context, files: createMemoryFileStore().store, input: { id: doc.id, expectedVersion: doc.version, title: "Reading", durationSeconds: 900 } });
    await removeLesson({ ...context, input: { id: course.videoId, expectedVersion: 1 } });
    const view = await createSection({ ...context, input: { courseId: course.courseId, title: "Practice" } });
    const practice = view.sections.find((section) => section.title === "Practice")!;
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: practice.id, title: "Check", durationSeconds: 60 } });
    await removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } });
    await updateQuestion({ ...context, input: { id: course.questionIds[1]!, expectedVersion: 1, question: singleChoice({
      n: 88,
    }) } });

    const review = await reviewCourseUpdate({ db, actorId: "author-1", courseId: course.courseId, countLearnersInProgress: async ({ courseId }) => {
      const rows = await db.select().from(courseProgress).where(and(eq(courseProgress.courseId, courseId), sql`${courseProgress.completedAt} is null`)).all();
      return rows.length;
    } });
    expect(review).toMatchObject({
      version: await updateVersion(course.courseId),
      liveVersion: course.liveVersion,
      courseFields: ["title"],
      sections: { added: [{ id: practice.id, title: "Practice" }], changed: [], removed: [] },
      lessons: {
        added: [{ id: quiz.id, title: "Check", type: "quiz" }],
        changed: [{ item: { id: course.documentId }, fields: ["durationSeconds"] }],
        removed: [{ id: course.videoId, title: "Welcome", type: "video" }],
      },
      examPool: { before: 20, after: 19 },
      problems: ["QUIZ_WITHOUT_QUESTIONS", "EXAM_POOL_TOO_SMALL"],
      warnings: [{ code: "LESSONS_ADDED", lessons: 1, learnersInProgress: 1 }, { code: "LESSONS_REMOVED", lessons: 1, learnersInProgress: 1 }],
    });
    expect(review.questions.removed).toMatchObject([{ id: course.questionIds[0], pool: "exam", lessonTitle: null }]);
    expect(review.questions.changed).toMatchObject([{ item: { id: course.questionIds[1] }, fields: expect.arrayContaining(["prompt", "contentJson"]) }]);
  });

  it("asks for no learner count when no lesson is added or removed", async () => {
    const course = await publishedCourse();
    await start(course.courseId);
    let asked = false;
    const review = await reviewCourseUpdate({ db, actorId: "author-1", courseId: course.courseId, countLearnersInProgress: async () => {
      asked = true;
      return 0;
    } });
    expect([asked, review.warnings, review.problems]).toEqual([false, [], []]);
  });
});

describe("files", () => {
  it("files only the update points at are the author's until publish; publish deletes what only the old live used", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    const { store: files } = createMemoryFileStore();
    // A live cover and a live PDF before the update.
    await db.update(courses).set({ status: "draft" }).where(eq(courses.id, course.courseId));
    await uploadCourseCover({ ...context, files, input: { id: course.courseId, expectedVersion: (await getCourseView({ db, actorId: "author-1", id: course.courseId })).version, file: fileOf({
      bytes: PNG_BYTES,
      name: "c.png",
      type: "image/png",
    }) } });
    const oldCover = (await db.select().from(courses).where(eq(courses.id, course.courseId)).get())!.coverKey!;
    await uploadLessonPdf({ ...context, files, input: { id: course.documentId, expectedVersion: 1, file: fileOf({
      bytes: PDF_BYTES,
      name: "a.pdf",
      type: "application/pdf",
    }) } });
    const oldPdf = (await db.select().from(lessons).where(eq(lessons.id, course.documentId)).get())!.pdfKey!;
    await db.update(courses).set({ status: "published" }).where(eq(courses.id, course.courseId));
    await db.delete(outboxMessages);

    await start(course.courseId);
    const view = await uploadCourseCover({ ...context, files, input: { id: course.courseId, expectedVersion: await updateVersion(course.courseId), file: fileOf({
      bytes: PNG_BYTES,
      name: "d.png",
      type: "image/png",
    }) } });
    const newCover = (await db.select().from(courseUpdates).get())!.coverKey!;
    const doc = await getLesson({ db, actorId: "author-1", id: course.documentId });
    await removeLessonPdf({ ...context, files, input: { id: doc.id, expectedVersion: doc.version } });
    expect(await r2DeleteKeys()).toEqual([]);

    const part = (key: string) => {
      const [folder = "", ownerId = "", fileName = ""] = key.split("/");
      return { folder, ownerId, fileName };
    };
    // The update's cover isn't public while the live one is.
    expect(await findStoredFile({ db, ...part(newCover) })).toMatchObject({ isPublic: false, learnerCourse: null });
    expect(await findStoredFile({ db, ...part(oldCover) })).toMatchObject({ isPublic: true });

    await publish({ courseId: course.courseId });
    expect(view.coverUrl).toBeTruthy();
    // The old cover, the PDF the update dropped, and the render tree of the document's old version (it changed).
    const oldTree = documentTreeKey({ lessonId: course.documentId, version: doc.version });
    expect(await r2DeleteKeys()).toEqual([oldCover, oldPdf, oldTree].sort());
    expect(await findStoredFile({ db, ...part(newCover) })).toMatchObject({ isPublic: true });
  });

  it("discard deletes the files only the update used, keeps the live ones, and leaves the live course as it was", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    const { store: files } = createMemoryFileStore();
    // A live cover, which the update keeps (same key): discard must not delete it.
    await db.update(courses).set({ status: "draft" }).where(eq(courses.id, course.courseId));
    await uploadCourseCover({ ...context, files, input: { id: course.courseId, expectedVersion: (await getCourseView({ db, actorId: "author-1", id: course.courseId })).version, file: fileOf({
      bytes: PNG_BYTES,
      name: "c.png",
      type: "image/png",
    }) } });
    await db.update(courses).set({ status: "published" }).where(eq(courses.id, course.courseId));
    await db.delete(outboxMessages);
    course.liveVersion = (await getCourseView({ db, actorId: "author-1", id: course.courseId })).liveVersion;
    const before = await liveRows(course.courseId);
    await start(course.courseId);
    const doc = await getLesson({ db, actorId: "author-1", id: course.documentId });
    await uploadLessonPdf({ ...context, files, input: { id: doc.id, expectedVersion: doc.version, file: fileOf({
      bytes: PDF_BYTES,
      name: "a.pdf",
      type: "application/pdf",
    }) } });
    const update = (await db.select().from(courseUpdates).get())!;
    const updatePdf = (await db.select().from(updateLessons).where(eq(updateLessons.id, course.documentId)).get())!.pdfKey!;

    expect(await errorOf(discardCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: update.version - 1 } }))).toMatchObject({ code: "VERSION_CONFLICT" });
    const view = await discardCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: await updateVersion(course.courseId) } });
    expect(view).toMatchObject({ update: null, version: course.liveVersion });
    expect(update.coverKey).toBe(before.course!.coverKey);
    expect(await r2DeleteKeys()).toEqual([updatePdf]);
    expect(await liveRows(course.courseId)).toEqual(before);
    expect(await db.select().from(updateLessons).all()).toEqual([]);
    expect(await errorOf(discardCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: 1 } }))).toMatchObject({ code: "UPDATE_NOT_FOUND", status: 404 });
  });

  it("the daily sweep keeps files an open update points at, and deletes render trees of updates that are gone", async () => {
    const course = await publishedCourse();
    const context = authorContext(db);
    const memory = createMemoryFileStore();
    await start(course.courseId);
    await uploadCourseCover({ ...context, files: memory.store, input: { id: course.courseId, expectedVersion: await updateVersion(course.courseId), file: fileOf({
      bytes: PNG_BYTES,
      name: "c.png",
      type: "image/png",
    }) } });
    const { src } = await uploadLessonImage({ ...context, files: memory.store, input: { id: course.documentId, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } });
    const doc = await getLesson({ db, actorId: "author-1", id: course.documentId });
    await updateLesson({ ...context, files: memory.store, input: { id: doc.id, expectedVersion: doc.version, title: "Reading", durationSeconds: 600, documentBody: `![A](${src})` } });
    const gone = "lesson-documents/updates/0190aaaa-0000-7000-8000-000000000000/x/1.f2.json";
    await memory.store.put(gone, new Uint8Array([1]), "application/json");
    const kept = [...memory.files.keys()].filter((key) => key !== gone);
    for (const file of memory.files.values()) file.uploadedAt = 0;

    await deleteUnsavedUploads({ db, files: memory.store, now: NOW });
    expect([...memory.files.keys()].sort()).toEqual(kept.sort());
  });
});

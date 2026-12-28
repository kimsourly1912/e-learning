// Archive, restore and permanent delete (decision 0086), written once and run on SQLite (course-archive.service.test.ts)
// and on local D1 (course-archive.d1.test.ts). That every edit procedure is refused is in course-ownership.rpc.test.ts;
// here the database refuses the same writes when the service's check came too early.
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { courses } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { verifyCertificate } from "#server/features/certificates";
import { restoreCourse as restoreAsAdmin, takeDownCourse } from "#server/features/courses/admin-courses.service";
import { listCatalog } from "#server/features/courses/catalog.service";
import { replaceTargetOf } from "#server/features/courses/content-target.service";
import { importCourse, replaceCourseFromFile } from "#server/features/courses/course-import.service";
import { discardCourseUpdate, publishCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import {
  accountCourseDeletion,
  archiveCourse,
  courseHasLearners,
  deleteCourse,
  getCourseView,
  listCoursePage,
  listCourses,
  publishCourse,
  restoreCourse,
  updateCourse,
  uploadCourseCover,
} from "#server/features/courses/courses.service";
import { updateLesson, uploadLessonPdf } from "#server/features/courses/lessons.service";
import { createSection, updateSection } from "#server/features/courses/sections.service";
import { startExam, submitExam } from "#server/features/exams/exams.service";
import { answerTry, certificatesOf, finishLessons, newExamLearner, SECOND, setCertificateName } from "#server/features/exams/tests/fixtures";
import { countCourseLearners } from "#server/features/progress";
import { completeDocument, getMyLearning, openLesson } from "#server/features/progress/progress.service";
import { buildLearnerCourse, newLearner, T0 } from "#server/features/progress/tests/fixtures";
import { createMemoryFileStore } from "#server/testing/files";
import { insertTestAuthor } from "#server/testing/users";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { SAMPLE_MANIFEST, sampleZip } from "./course-files";
import { authorContext, errorOf, fileOf, PDF_BYTES, PNG_BYTES } from "./fixtures";

/** A Db whose next batch first runs `before`, as if someone else acted between the service's reads and its batch. */
function racingDb(options: { db: Db; before: () => Promise<unknown> }): Db {
  const { db, before } = options;
  let raced = false;
  return new Proxy(db, {
    get(target, key) {
      if (key === "batch") {
        return async (statements: Parameters<Db["batch"]>[0]) => {
          if (!raced) {
            raced = true;
            await before();
          }
          return target.batch(statements);
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** The database must hold the author author-1, who owns every built course. */
export function defineCourseArchiveTests(getDb: () => Db) {
  let counter = 0;
  const nextKey = () => `archive-${counter += 1}`;
  const png = () => fileOf({ bytes: PNG_BYTES, name: "a.png", type: "image/png" });
  const view = (id: string) => getCourseView({ db: getDb(), actorId: "author-1", id });
  const input = async (id: string) => ({ id, expectedVersion: (await view(id)).liveVersion });
  const archive = async (id: string) => archiveCourse({ ...authorContext(getDb()), input: await input(id) });
  const restore = async (id: string) => restoreCourse({ ...authorContext(getDb()), input: await input(id) });
  const remove = async (id: string) => deleteCourse({ ...authorContext(getDb()), input: await input(id) });
  const startUpdate = async (id: string) =>
    startCourseUpdate({ ...authorContext(getDb()), input: { courseId: id, expectedVersion: (await view(id)).liveVersion } });
  const inApi = async (id: string) => (await listCoursePage({ db: getDb(), actorId: "author-1" })).courses.find((item) => item.courseId === id);
  const auditOf = async (id: string) => {
    const rows = await getDb().select().from(auditEvents).where(eq(auditEvents.targetId, id)).orderBy(auditEvents.id).all();
    return rows.map((row) => row.action);
  };
  const rowsOf = async (id: string) => {
    const db = getDb();
    const counts: Record<string, number> = {};
    for (const table of ["sections", "lessons", "questions", "course_updates", "update_sections", "update_lessons", "update_questions", "course_reports"]) {
      const row = await db.get<{ n: number }>(sql.raw(`select count(*) as n from ${table} where course_id = '${id}'`));
      counts[table] = Number(row?.n);
    }
    return counts;
  };

  describe("archive and restore", () => {
    it("published: hidden from the catalog at once, back as unpublished, and a learner who started can finish", async () => {
      const db = getDb();
      const { course, learner, userId } = await newExamLearner({ db, key: nextKey(), userId: `learner-${counter}` });
      const { courseId } = course;
      const inCatalog = async () => (await listCatalog({ db, input: {} })).courses.some((item) => item.id === courseId);
      await openLesson({ db, files: createMemoryFileStore().store, actor: learner, courseId, lessonId: course.documentId, now: T0 });
      await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 });
      expect(await inCatalog()).toBe(true);

      expect(await archive(courseId)).toMatchObject({ status: "unpublished", archivedAt: expect.any(Number) });
      expect(await inCatalog()).toBe(false);
      expect(JSON.stringify(await getMyLearning({ db, actor: learner, now: T0 }))).toContain(courseId);

      // A new learner can't start it.
      const stranger = await newLearner({ db, id: `stranger-${counter}` });
      expect(await errorOf(completeDocument({ db, actor: stranger, lessonId: course.documentId, now: T0 }))).toMatchObject({ status: 404 });

      await finishLessons({ db, actor: learner, course, now: T0 + SECOND });
      await setCertificateName({ db, userId, now: T0 });
      const started = await startExam({ db, actor: learner, courseId, now: T0 + SECOND });
      await answerTry({ db, actor: learner, view: started, right: 10, now: T0 + SECOND });
      await submitExam({ db, actor: learner, input: { courseId, tryId: started.openTry!.id }, now: T0 + 2 * SECOND });
      const [certificate] = await certificatesOf({ db, userId });
      expect(certificate).toMatchObject({ courseId });

      expect(await restore(courseId)).toMatchObject({ status: "unpublished", archivedAt: null });
      expect(await inCatalog()).toBe(false);
      expect(await auditOf(courseId)).toEqual(expect.arrayContaining(["course.archive", "course.restore"]));

      // The certificate holds the course for good.
      await archive(courseId);
      expect(await errorOf(remove(courseId))).toMatchObject({ code: "COURSE_HAS_LEARNERS", status: 409, message: "Learners have used this course. You can keep it archived." });
      expect(await verifyCertificate({ db, id: certificate!.id })).toBeTruthy();
    });

    it("draft: back as a draft that can be edited; a wrong state or a stale version is 409", async () => {
      const db = getDb();
      const context = authorContext(db);
      const { courseId } = await buildLearnerCourse({ db, key: nextKey(), publish: false });
      const { version } = await view(courseId);
      expect(await errorOf(restore(courseId))).toMatchObject({ code: "INVALID_STATE", status: 409 });
      expect(await errorOf(archiveCourse({ ...context, input: { id: courseId, expectedVersion: version - 1 } }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
      expect(await archive(courseId)).toMatchObject({ status: "draft", version: version + 1 });
      expect(await errorOf(archive(courseId))).toMatchObject({ code: "INVALID_STATE" });
      expect(await errorOf(restoreCourse({ ...context, input: { id: courseId, expectedVersion: version } }))).toMatchObject({ code: "VERSION_CONFLICT" });
      expect(await restore(courseId)).toMatchObject({ status: "draft", archivedAt: null });
      await createSection({ ...context, input: { courseId, title: "Again" } });
    });

    it("another author gets 404 for archive, restore, delete and the learner check", async () => {
      const db = getDb();
      const { courseId } = await buildLearnerCourse({ db, key: nextKey(), publish: false });
      const other = { ...authorContext(db), actorId: `other-${counter}` };
      await insertTestAuthor({ db, id: other.actorId });
      const notFound = { code: "COURSE_NOT_FOUND", status: 404 };
      expect(await errorOf(archiveCourse({ ...other, input: await input(courseId) }))).toMatchObject(notFound);
      expect(await errorOf(deleteCourse({ ...other, input: await input(courseId) }))).toMatchObject(notFound);
      expect(await errorOf(courseHasLearners({ db, actorId: other.actorId, id: courseId, countLearners: countCourseLearners }))).toMatchObject(notFound);
      await archive(courseId);
      expect(await errorOf(restoreCourse({ ...other, input: await input(courseId) }))).toMatchObject(notFound);
      expect(await errorOf(deleteCourse({ ...other, input: await input(courseId) }))).toMatchObject(notFound);
    });

    it("keeps an open update, which can be published after a restore and a new publish", async () => {
      const db = getDb();
      const context = authorContext(db);
      const { courseId } = await buildLearnerCourse({ db, key: nextKey() });
      await startUpdate(courseId);
      const { version } = await createSection({ ...context, input: { courseId, title: "In the update" } });
      const archived = await archive(courseId);
      expect(archived).toMatchObject({ version, update: { baseVersion: archived.liveVersion } });
      const restored = await restore(courseId);
      expect(restored).toMatchObject({ version, update: { baseVersion: restored.liveVersion } });
      await db.run(sql`delete from update_sections where course_id = ${courseId} and title = 'In the update'`);
      await publishCourseUpdate({ ...context, input: { courseId, expectedVersion: (await view(courseId)).version } });
    });

    it("an admin's takedown and restore work on it and never publish it; the author can archive a taken-down course but not delete it", async () => {
      const db = getDb();
      const { courseId } = await buildLearnerCourse({ db, key: nextKey() });
      const admin = { ...authorContext(db), actorId: "admin-1", siteOrigin: "http://localhost:3000" };
      const row = async () => (await db.select().from(courses).where(eq(courses.id, courseId)).get())!;
      await takeDownCourse({ ...admin, input: { id: courseId, expectedVersion: (await row()).version, reason: "Copied" } });
      expect(await errorOf(remove(courseId))).toMatchObject({ code: "COURSE_TAKEN_DOWN", status: 409 });
      await archive(courseId);
      expect(await errorOf(remove(courseId))).toMatchObject({ code: "COURSE_TAKEN_DOWN", status: 409 });
      await restoreAsAdmin({ ...admin, input: { id: courseId, expectedVersion: (await row()).version, reason: "Checked" } });
      expect(await row()).toMatchObject({ status: "unpublished", archivedAt: expect.any(Number), takenDownAt: null });
      await remove(courseId);
      expect(await row()).toBeUndefined();
    });

    it("is marked in the author's list and the API's, and refuses the API's replace", async () => {
      const db = getDb();
      const { courseId } = await buildLearnerCourse({ db, key: nextKey(), publish: false });
      expect(await inApi(courseId)).toMatchObject({ archived: false });
      await archive(courseId);
      expect(await inApi(courseId)).toMatchObject({ archived: true });
      expect((await listCourses({ db, actorId: "author-1" })).find((item) => item.id === courseId)).toMatchObject({ archived: true });
      expect(await errorOf(replaceTargetOf({ db, actorId: "author-1", courseId }))).toMatchObject({ code: "COURSE_ARCHIVED", status: 409 });
    });

    it("isn't an edit by a person: a draft keeps its editedOnSite through an archive and a restore", async () => {
      const db = getDb();
      const roundTrip = async (id: string) => {
        await archive(id);
        const archived = await inApi(id);
        await restore(id);
        return [archived?.editedOnSite, (await inApi(id))?.editedOnSite];
      };
      const { courseId } = await importCourse({ ...authorContext(db), files: createMemoryFileStore().store, bytes: sampleZip() });
      expect(await roundTrip(courseId)).toEqual([false, false]);
      // Edited by a person, and then the same again: still edited.
      await createSection({ ...authorContext(db), input: { courseId, title: "By hand" } });
      expect(await roundTrip(courseId)).toEqual([true, true]);
      const { courseId: withoutFile } = await buildLearnerCourse({ db, key: nextKey(), publish: false });
      expect(await roundTrip(withoutFile)).toEqual([true, true]);
    });
  });

  describe("the database refuses writes to an archived course", () => {
    it.each(["draft", "live"] as const)("%s: a write whose check ran before the archive is a 409 and changes nothing", async (state) => {
      const db = getDb();
      const { courseId, sectionId, documentId } = await buildLearnerCourse({ db, key: nextKey(), publish: state === "live" });
      if (state === "live") await startUpdate(courseId);
      const files = createMemoryFileStore();
      const course = await view(courseId);
      const { version, liveVersion, title, summary, description, categoryId } = course;
      const updateId = course.update?.id ?? null;
      const writes: Record<string, (racing: Db) => Promise<unknown>> = {
        section: (racing) => updateSection({ ...authorContext(racing), input: { id: sectionId, expectedVersion: 1, title: "Late" } }),
        newSection: (racing) => createSection({ ...authorContext(racing), input: { courseId, title: "Late" } }),
        lesson: (racing) => updateLesson({ ...authorContext(racing), files: files.store, input: { id: documentId, expectedVersion: 1, title: "Late", durationSeconds: 60 } }),
        details: (racing) => updateCourse({ ...authorContext(racing), input: { id: courseId, expectedVersion: version, title: `${title} late`, summary, description, categoryId } }),
        cover: (racing) => uploadCourseCover({ ...authorContext(racing), files: files.store, input: { id: courseId, expectedVersion: version, file: png() } }),
        replace: (racing) => replaceCourseFromFile({ ...authorContext(racing), files: files.store, courseId, expectedVersion: version, expectedUpdateId: updateId, bytes: sampleZip(SAMPLE_MANIFEST) }),
        publish: (racing) => state === "draft"
          ? publishCourse({ ...authorContext(racing), input: { id: courseId, expectedVersion: liveVersion } })
          : publishCourseUpdate({ ...authorContext(racing), input: { courseId, expectedVersion: version } }),
        ...(state === "live" ? { discard: (racing: Db) => discardCourseUpdate({ ...authorContext(racing), input: { courseId, expectedVersion: version } }) } : {}),
      };
      // Sets only the column, so no version check can be what stops the write.
      const setArchived = (at: number | null) => db.update(courses).set({ archivedAt: at, status: state === "live" ? "unpublished" : "draft" }).where(eq(courses.id, courseId)).run();
      for (const [name, write] of Object.entries(writes)) {
        const before = JSON.stringify([(await view(courseId)).sections, await rowsOf(courseId)]);
        const error = await errorOf(write(racingDb({ db, before: () => setArchived(1) })));
        expect([name, error.status, error.code]).toEqual([name, 409, "COURSE_ARCHIVED"]);
        expect([name, JSON.stringify([(await view(courseId)).sections, await rowsOf(courseId)])]).toEqual([name, before]);
        await setArchived(null);
      }
      expect(files.files.size).toBe(0);
    });

    it("every content table, straight in SQL; and it can never be published while archived or by a restore", async () => {
      const db = getDb();
      const { courseId, sectionId, quizId, videoId } = await buildLearnerCourse({ db, key: nextKey(), publish: false });
      // An empty section, so its delete reaches no other table's trigger.
      await createSection({ ...authorContext(db), input: { courseId, title: "Empty" } });
      await publishCourse({ ...authorContext(db), input: await input(courseId) });
      await startUpdate(courseId);
      const archived = "COURSE_ARCHIVED";
      const fails = async (statement: string) => {
        // drizzle puts the database's own message on the cause.
        const error = await db.run(sql.raw(statement)).then(() => null, (thrown: unknown) => thrown as Error);
        const text = error === null ? "" : `${error.message} ${String(error.cause)}`;
        expect([statement, text.includes(archived)]).toEqual([statement, true]);
      };
      await fails(`update courses set archived_at = 1 where id = '${courseId}'`);
      await archive(courseId);
      await fails(`update courses set status = 'published' where id = '${courseId}'`);
      await fails(`update courses set archived_at = null, status = 'published' where id = '${courseId}'`);
      await fails(`update courses set title = 'X' where id = '${courseId}'`);
      for (const table of ["sections", "lessons", "questions", "update_sections", "update_lessons", "update_questions"]) {
        await fails(`update ${table} set sort_order = sort_order + 1 where course_id = '${courseId}'`);
        await fails(`delete from ${table} where course_id = '${courseId}'`);
      }
      for (const table of ["sections", "update_sections"]) {
        await fails(`insert into ${table} (id, course_id, title, created_at, updated_at) values ('new-${courseId}', '${courseId}', 'X', 1, 1)`);
      }
      await fails(`delete from sections where course_id = '${courseId}' and title = 'Empty'`);
      await fails(`delete from lessons where id = '${videoId}'`);
      await fails(`insert into lessons (id, course_id, section_id, type, title, duration_seconds, slug, created_at, updated_at) values ('l-${courseId}', '${courseId}', '${sectionId}', 'quiz', 'X', 60, 'x', 1, 1)`);
      await fails(`insert into questions (id, course_id, pool, lesson_id, type, prompt, content_json, answer_key_json, created_at, updated_at) values ('q-${courseId}', '${courseId}', 'lesson', '${quizId}', 'single', 'X', '{}', '{}', 1, 1)`);
      await fails(`insert into course_updates (course_id, id, base_version, title, category_id, created_at, updated_at) select id, 'u-' || id, version, 'X', category_id, 1, 1 from courses where id = '${courseId}'`);
      await fails(`update course_updates set title = 'X' where course_id = '${courseId}'`);
      await fails(`delete from course_updates where course_id = '${courseId}'`);
    });

    it("refuses to start an update", async () => {
      const db = getDb();
      const { courseId } = await buildLearnerCourse({ db, key: nextKey() });
      const { liveVersion } = await view(courseId);
      const racing = racingDb({ db, before: () => db.update(courses).set({ archivedAt: 1, status: "unpublished" }).where(eq(courses.id, courseId)).run() });
      expect(await errorOf(startCourseUpdate({ ...authorContext(racing), input: { courseId, expectedVersion: liveVersion } }))).toMatchObject({ code: "COURSE_ARCHIVED" });
      expect(await rowsOf(courseId)).toMatchObject({ course_updates: 0 });
    });
  });

  describe("permanent delete", () => {
    it("removes an archived course with its content, open update and reports, and queues every file", async () => {
      const db = getDb();
      const context = authorContext(db);
      const files = createMemoryFileStore();
      const { courseId, documentId } = await buildLearnerCourse({ db, key: nextKey(), publish: false });
      await uploadCourseCover({ ...context, files: files.store, input: { id: courseId, expectedVersion: (await view(courseId)).version, file: png() } });
      await uploadLessonPdf({ ...context, files: files.store, input: { id: documentId, expectedVersion: 1, file: fileOf({ bytes: PDF_BYTES, name: "a.pdf", type: "application/pdf" }) } });
      await publishCourse({ ...context, input: await input(courseId) });
      await startUpdate(courseId);
      await uploadCourseCover({ ...context, files: files.store, input: { id: courseId, expectedVersion: (await view(courseId)).version, file: png() } });
      await uploadLessonPdf({ ...context, files: files.store, input: { id: documentId, expectedVersion: 2, file: fileOf({ bytes: PDF_BYTES, name: "b.pdf", type: "application/pdf" }) } });
      const reporter = await newLearner({ db, id: `reporter-${counter}` });
      await db.run(sql`insert into course_reports (id, course_id, reporter_user_id, reason, created_at) values (${`report-${counter}`}, ${courseId}, ${reporter.kind === "user" ? reporter.userId : ""}, 'copied', 1)`);
      const stored = [...files.files.keys()].filter((key) => key.includes(courseId) || key.includes(documentId));
      expect(stored.filter((key) => key.startsWith("covers/"))).toHaveLength(2);
      expect(stored.filter((key) => key.startsWith("lesson-pdfs/"))).toHaveLength(2);
      expect(await rowsOf(courseId)).toMatchObject({ course_updates: 1, course_reports: 1 });

      expect(await errorOf(remove(courseId))).toMatchObject({ code: "INVALID_STATE", status: 409 });
      const { liveVersion } = await archive(courseId);
      expect(await errorOf(deleteCourse({ ...context, input: { id: courseId, expectedVersion: liveVersion - 1 } }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
      await remove(courseId);

      expect(await db.select().from(courses).where(eq(courses.id, courseId)).get()).toBeUndefined();
      expect(Object.values(await rowsOf(courseId)).every((count) => count === 0)).toBe(true);
      const queued = (await db.select().from(outboxMessages).where(eq(outboxMessages.kind, "r2_delete")).all()).map((row) => JSON.stringify(row));
      for (const key of stored) expect([key, queued.some((row) => row.includes(key))]).toEqual([key, true]);
      expect(await auditOf(courseId)).toContain("course.delete");
    });

    it("a learner who starts at the same moment makes it fail and keeps their progress", async () => {
      const db = getDb();
      const { courseId } = await buildLearnerCourse({ db, key: nextKey() });
      const userId = `racer-${counter}`;
      await newLearner({ db, id: userId });
      await archive(courseId);
      const racing = racingDb({
        db,
        before: () => db.run(sql`insert into course_progress (user_id, course_id, started_at, last_activity_at) values (${userId}, ${courseId}, 1, 1)`) as Promise<unknown>,
      });
      expect(await errorOf(deleteCourse({ ...authorContext(racing), input: await input(courseId) }))).toMatchObject({ code: "COURSE_HAS_LEARNERS", status: 409 });
      expect(await rowsOf(courseId)).toMatchObject({ sections: 1 });
      expect(await courseHasLearners({ db, actorId: "author-1", id: courseId, countLearners: countCourseLearners })).toEqual({ hasLearners: true });
    });

    it("a takedown or a restore at the same moment stops it", async () => {
      const db = getDb();
      const { courseId } = await buildLearnerCourse({ db, key: nextKey() });
      await archive(courseId);
      const race = async (before: () => Promise<unknown>) => errorOf(deleteCourse({ ...authorContext(racingDb({ db, before })), input: await input(courseId) }));
      const set = (values: Partial<typeof courses.$inferInsert>) => db.update(courses).set(values).where(eq(courses.id, courseId)).run();
      expect(await race(() => set({ takenDownAt: 1, takedownReason: "Copied", takenDownBy: "admin" }))).toMatchObject({ code: "COURSE_TAKEN_DOWN" });
      await set({ takenDownAt: null, takedownReason: null, takenDownBy: null });
      expect(await race(() => set({ archivedAt: null }))).toMatchObject({ code: "INVALID_STATE" });
    });

    it("deleting the author's account takes archived drafts, and still stops at a course that left draft", async () => {
      const db = getDb();
      const actorId = `leaving-${nextKey()}`;
      await insertTestAuthor({ db, id: actorId });
      const { courseId } = await buildLearnerCourse({ db, key: nextKey(), publish: false });
      await archive(courseId);
      await db.update(courses).set({ ownerId: actorId }).where(eq(courses.id, courseId));
      const options = { db, actorId, requestId: null, now: T0 };
      const deletion = await accountCourseDeletion(options);
      expect(deletion.blocked).toBe(false);
      if (!deletion.blocked) await runBatch({ db, steps: deletion.steps });
      expect(await db.select().from(courses).where(eq(courses.id, courseId)).get()).toBeUndefined();

      const left = await buildLearnerCourse({ db, key: nextKey() });
      await archive(left.courseId);
      await db.update(courses).set({ ownerId: actorId }).where(eq(courses.id, left.courseId));
      expect(await accountCourseDeletion(options)).toEqual({ blocked: true });
    });
  });
}

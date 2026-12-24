// Courses the admin closed (M28, decision 0068), written once and run on SQLite (closed-course.service.test.ts) and on
// local D1 (closed-course.d1.test.ts). Taken down: no learner read or write gets in, enrolled or not. A revoked or
// suspended author's: gone from every public read, while who started it finishes it. Rows are changed directly here: the
// admin's calls have their own tests (accounts/tests/admin-actions.scenarios.ts).
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { user } from "#server/db/schema/auth";
import { categories, courses } from "#server/db/schema/courses";
import { verifyCertificate } from "#server/features/certificates";
import { listCategoriesWithPublishedCourses } from "#server/features/courses/catalog.repository";
import { findLessonRedirect, getPublicCourse, getPublicLesson, listCatalog, listSitemapEntries } from "#server/features/courses/catalog.service";
import { findCourseOfFile } from "#server/features/courses/courses.repository";
import { claimCertificate } from "#server/features/exams/certificate-claim.service";
import { closeExpiredTries, getExam, issueWaitingCertificates, saveExamAnswer, startExam, submitExam } from "#server/features/exams/exams.service";
import { mayReadCourseFiles } from "#server/features/progress";
import { carryOver, completeDocument, downloadDocument, getLessonState, getMyLearning, openLesson, recordHeartbeat } from "#server/features/progress/progress.service";
import { getQuiz, submitQuiz } from "#server/features/progress/quiz.service";
import { newLearner, VISITOR } from "#server/features/progress/tests/fixtures";
import { createMemoryFileStore } from "#server/testing/files";
import { TEST_AUTHOR_ID } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { lessonHref } from "#shared/utils/lesson-pages";
import { answerTry, AUTHOR, certificatesOf, errorOf, finishLessons, HOUR, newExamLearner, SECOND, setCertificateName, T0, triesOf, TRY_MS } from "./fixtures";
import type { BuiltCourse } from "./fixtures";

const { store: files } = createMemoryFileStore();

/** A Db whose next batch first runs `before`, as if the admin acted between the service's reads and its batch. */
function racingDb(options: { db: Db; before: () => Promise<unknown> }): Db {
  const { db, before } = options;
  return new Proxy(db, {
    get(target, key) {
      if (key === "batch") {
        return async (statements: Parameters<Db["batch"]>[0]) => {
          await before();
          return target.batch(statements);
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** The database must hold the author TEST_AUTHOR_ID, who owns every built course. */
export function defineClosedCourseTests(getDb: () => Db) {
  let counter = 0;

  /** A learner who finished every lesson and typed a certificate name, in a published course. */
  async function enrolled(options: { examEnabled?: boolean } = {}) {
    counter += 1;
    const db = getDb();
    const { course, learner, userId } = await newExamLearner({ db, key: `closed-course-${counter}`, userId: `closed-learner-${counter}`, examEnabled: options.examEnabled });
    await finishLessons({ db, actor: learner, course, now: T0 });
    await setCertificateName({ db, userId, now: T0 });
    return { db, course, learner, userId, courseId: course.courseId };
  }

  const takeDown = (courseId: string) => getDb().update(courses).set({ takenDownAt: T0, takedownReason: "Copied", takenDownBy: "admin" }).where(eq(courses.id, courseId));
  const restore = (courseId: string) => getDb().update(courses).set({ takenDownAt: null, takedownReason: null, takenDownBy: null }).where(eq(courses.id, courseId));
  const setOwner = (values: Partial<typeof user.$inferInsert>) => getDb().update(user).set(values).where(eq(user.id, TEST_AUTHOR_ID));
  const NOT_FOUND = { status: 404, code: expect.stringMatching(/^(COURSE|LESSON)_NOT_FOUND$/) };

  /** What the public pages show of the course: every read of the catalog repository. */
  async function publicReads(course: BuiltCourse) {
    const db = getDb();
    const { courseId, documentId, videoId } = course;
    const listed = await listCatalog({ db, input: {} });
    const category = await db.select({ slug: categories.slug }).from(categories).innerJoin(courses, eq(courses.categoryId, categories.id)).where(eq(courses.id, courseId)).get();
    const player = lessonHref({ courseId, coursePublished: false, lesson: { id: documentId, type: "document" } });
    return {
      catalog: listed.courses.some((item) => item.id === courseId),
      // Each built course has a category of its own.
      category: (await listCategoriesWithPublishedCourses(db)).some((item) => item.slug === category?.slug),
      page: await getPublicCourse({ db, id: courseId }).then(() => true, () => false),
      lesson: await getPublicLesson({ db, files, courseId, lessonId: documentId }).then(() => true, () => false),
      redirects: [await findLessonRedirect({ db, path: player }), await findLessonRedirect({ db, path: `/courses/${courseId}/${videoId}` })].map(Boolean),
      sitemap: JSON.stringify(await listSitemapEntries(db)).includes(courseId),
    };
  }

  const SHOWN = { catalog: true, category: true, page: true, lesson: true, redirects: [true, false], sitemap: true };
  const HIDDEN = { catalog: false, category: false, page: false, lesson: false, redirects: [false, false], sitemap: false };

  describe("a taken-down course", () => {
    it("leaves every public read, and comes back when it is restored", async () => {
      const { course, courseId } = await enrolled();
      expect(await publicReads(course)).toEqual(SHOWN);
      await takeDown(courseId);
      expect(await publicReads(course)).toEqual(HIDDEN);
      await restore(courseId);
      expect(await publicReads(course)).toEqual(SHOWN);
    });

    it.each(["published", "unpublished"] as const)("%s: refuses an enrolled learner, a new one and a visitor everywhere", async (status) => {
      const { db, course, learner, courseId } = await enrolled();
      const started = await startExam({ db, actor: learner, courseId, now: T0 });
      const tryId = started.openTry!.id;
      const stranger = await newLearner({ db, id: `closed-stranger-${counter}` });
      await db.update(courses).set({ status }).where(eq(courses.id, courseId));
      await takeDown(courseId);
      const now = T0 + SECOND;
      const { videoId, documentId, quizId } = course;

      for (const actor of [learner, stranger, VISITOR]) {
        expect(await errorOf(openLesson({ db, files, actor, courseId, lessonId: videoId, now }))).toMatchObject(NOT_FOUND);
      }
      const calls: Record<string, (actor: Actor) => Promise<unknown>> = {
        state: (actor) => getLessonState({ db, actor, courseId, lessonId: documentId, now }),
        heartbeat: (actor) => recordHeartbeat({ db, actor, input: { lessonId: videoId, positionSeconds: 5 }, now }),
        document: (actor) => completeDocument({ db, actor, lessonId: documentId, now }),
        pdf: (actor) => downloadDocument({ db, actor, files, courseId, lessonId: documentId }),
        quiz: (actor) => getQuiz({ db, actor, lessonId: quizId }),
        quizSubmit: (actor) => submitQuiz({ db, actor, input: { lessonId: quizId, answers: [] }, now }),
        exam: (actor) => getExam({ db, actor, courseId, now }),
        examStart: (actor) => startExam({ db, actor, courseId, now }),
        examSubmit: (actor) => submitExam({ db, actor, input: { courseId, tryId }, now }),
        claim: (actor) => claimCertificate({ db, actor, input: { courseId }, now }),
      };
      for (const [name, run] of Object.entries(calls)) {
        for (const actor of [learner, stranger]) expect(await errorOf(run(actor)), name).toMatchObject(NOT_FOUND);
      }
      const question = started.openTry!.questions[0]!;
      const answer = { type: "single" as const, choiceId: question.type === "single" ? question.choices[0]!.id : "" };
      expect(await errorOf(saveExamAnswer({ db, actor: learner, input: { tryId, position: 1, answer }, now }))).toMatchObject({ status: 404, code: "COURSE_NOT_FOUND" });
      expect(await carryOver({ db, actor: stranger, input: { lessonIds: [videoId] }, now })).toEqual({ carriedOver: 0 });
      expect(await getMyLearning({ db, actor: learner, now })).toMatchObject({ inProgress: [], finished: [] });

      const ofFile = (await findCourseOfFile({ db, id: courseId }))!;
      expect(ofFile.status).toBe("taken_down");
      expect(await mayReadCourseFiles({ db, actor: learner, course: ofFile })).toBe(false);
      expect(await triesOf({ db, userId: `closed-learner-${counter}` })).toMatchObject([{ status: "open" }]);
    });

    it("still opens for its author, as a preview", async () => {
      const { db, course, courseId } = await enrolled();
      await takeDown(courseId);
      expect(await openLesson({ db, files, actor: AUTHOR, courseId, lessonId: course.videoId, now: T0 })).toMatchObject({ mode: "preview", course: { status: "unpublished" } });
      expect(await getExam({ db, actor: AUTHOR, courseId, now: T0 })).toMatchObject({ status: "preview" });
    });

    it("saves no answer and issues no certificate when the takedown lands between the read and the write", async () => {
      const { db, learner, courseId } = await enrolled();
      const view = await startExam({ db, actor: learner, courseId, now: T0 });
      const racing = racingDb({ db, before: () => takeDown(courseId) });
      expect(await errorOf(answerTry({ db: racing, actor: learner, view, right: 1, now: T0 + SECOND }))).toMatchObject({ code: "COURSE_NOT_FOUND" });

      const claimer = await enrolled({ examEnabled: false });
      const racingClaim = racingDb({ db, before: () => takeDown(claimer.courseId) });
      expect(await errorOf(claimCertificate({ db: racingClaim, actor: claimer.learner, input: { courseId: claimer.courseId }, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND" });
      expect(await certificatesOf({ db, userId: claimer.userId })).toEqual([]);
    });

    it("an open try is graded at its deadline and counts; a pass gets its certificate after the course is restored", async () => {
      const { db, learner, userId, courseId } = await enrolled();
      const view = await startExam({ db, actor: learner, courseId, now: T0 });
      await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
      await takeDown(courseId);
      const later = T0 + TRY_MS + HOUR;
      await closeExpiredTries({ db, now: later });
      expect(await triesOf({ db, userId })).toMatchObject([{ tryNumber: 1, status: "passed", closedBy: "deadline" }]);
      expect(await issueWaitingCertificates({ db, actor: learner, now: later })).toEqual({ issued: 0 });
      expect(await certificatesOf({ db, userId })).toEqual([]);

      await restore(courseId);
      expect(await getExam({ db, actor: learner, courseId, now: later })).toMatchObject({ status: "passed", certificate: { fullName: "Dara Sok" } });
      const [certificate] = await certificatesOf({ db, userId });
      expect(await verifyCertificate({ db, id: certificate!.id })).toMatchObject({ status: "valid", courseId, courseTakenDown: false });
      await takeDown(courseId);
      expect(await verifyCertificate({ db, id: certificate!.id })).toMatchObject({ status: "valid", courseId: null, courseTakenDown: true });
    });
  });

  describe("a course whose author was revoked or suspended", () => {
    const active = { authorStatus: "active", authorRevokedReason: null, suspendedAt: null, suspendedReason: null, suspendedBy: null } as const;

    it.each([
      ["revoked", { authorStatus: "revoked", authorRevokedReason: "Spam" }],
      ["suspended", { suspendedAt: new Date(T0), suspendedReason: "Spam", suspendedBy: "admin" }],
    ] as const)("%s: leaves every public read and takes no new learner; who started it finishes it", async (_name, values) => {
      const { db, course, learner, userId, courseId } = await enrolled();
      const claimer = await enrolled({ examEnabled: false });
      const stranger = await newLearner({ db, id: `closed-newcomer-${counter}` });
      expect(await publicReads(course)).toEqual(SHOWN);
      try {
        await setOwner(values);
        // Like an unpublished course: the video's public address goes to the player, which decides who may open it (0083).
        expect(await publicReads(course)).toEqual({ ...HIDDEN, redirects: [false, true] });
        for (const actor of [stranger, VISITOR]) {
          expect(await errorOf(openLesson({ db, files, actor, courseId, lessonId: course.videoId, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND" });
        }
        expect(await carryOver({ db, actor: stranger, input: { lessonIds: [course.videoId] }, now: T0 })).toEqual({ carriedOver: 0 });

        expect(await openLesson({ db, files, actor: learner, courseId, lessonId: course.videoId, now: T0 })).toMatchObject({ course: { status: "unpublished" } });
        expect(await getQuiz({ db, actor: learner, lessonId: course.quizId })).toMatchObject({ completed: true });
        const view = await startExam({ db, actor: learner, courseId, now: T0 });
        await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
        expect(await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND })).toMatchObject({ status: "passed", certificate: { fullName: "Dara Sok" } });
        const [certificate] = await certificatesOf({ db, userId });
        expect(await verifyCertificate({ db, id: certificate!.id })).toMatchObject({ status: "valid", courseId: null, courseTakenDown: false });
        await claimCertificate({ db, actor: claimer.learner, input: { courseId: claimer.courseId }, now: T0 });
        expect(await certificatesOf({ db, userId: claimer.userId })).toHaveLength(1);
      } finally {
        await setOwner(active);
      }
      expect(await publicReads(course)).toEqual(SHOWN);
    });
  });
}

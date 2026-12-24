import { beforeEach, describe, expect, it } from "vitest";
import { getMeSummary } from "#server/features/me/me.service";
import { publicLessonPath } from "#shared/utils/lesson-pages";
import { answerTry, finishLessons, HOUR, newExamLearner, setCertificateName, T0 } from "#server/features/exams/tests/fixtures";
import { startExam, submitExam } from "#server/features/exams/exams.service";
import { claimCertificate } from "#server/features/exams/certificate-claim.service";
import { carryOver, completeDocument, getMyLearning, openLesson } from "#server/features/progress/progress.service";
import { AUTHOR, buildLearnerCourse, learnerActor, newLearner, removeLessonAsAuthor, unpublish, VISITOR } from "#server/features/progress/tests/fixtures";
import type { Actor } from "#server/auth/actor";
import { courseProgress } from "#server/db/schema/progress";
import { isReplayOwed } from "#server/features/points";
import { getMyProfile } from "#server/features/profiles";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { createMemoryFileStore } from "#server/testing/files";

// The signed-in summary: every number is the owning feature's (My learning, the exam page), for the session user only,
// and the asked-for course ids are only a filter.

let db: Db;
let client: Awaited<ReturnType<typeof createAuthorTestDb>>["client"];

beforeEach(async () => {
  ({ db, client } = await createAuthorTestDb());
});

/** Every row of every table, to prove a call wrote nothing. */
async function snapshot() {
  const tables = await client.execute("select name from sqlite_master where type = 'table' order by name");
  const dump: Record<string, unknown[]> = {};
  for (const row of tables.rows) {
    const name = String(row.name);
    dump[name] = (await client.execute(`select * from "${name}" order by rowid`)).rows.map((item) => ({ ...item }));
  }
  return JSON.stringify(dump);
}

interface SummaryOfOptions {
  actor: Actor;
  courseIds?: string[];
  now?: number;
}

function summaryOf(options: SummaryOfOptions) {
  const { actor, courseIds = [], now = T0 } = options;
  return getMeSummary({ db, actor, input: { courseIds }, applicationsOpen: false, now });
}

interface SignedInOptions {
  actor: Actor;
  courseIds?: string[];
  now?: number;
}

async function signedIn(options: SignedInOptions) {
  const { actor, courseIds = [], now = T0 } = options;
  const view = await summaryOf({ actor, courseIds, now });
  if (!view.signedIn) throw new Error("expected a signed-in summary");
  return view;
}

describe("getMeSummary", () => {
  it("answers a visitor with signed out, reading nothing else", async () => {
    expect(await summaryOf({ actor: VISITOR, courseIds: ["anything"] })).toEqual({ signedIn: false });
  });

  it("gives a new learner their profile, zero points and no courses", async () => {
    const course = await buildLearnerCourse({ db, key: "intro" });
    const learner = await newLearner({ db, id: "learner-1" });
    const profile = await getMyProfile({ db, userId: "learner-1", now: T0 });
    const view = await signedIn({ actor: learner, courseIds: [course.courseId] });
    expect(view.profile).toEqual({ nickname: profile.nickname, avatarId: profile.avatarId });
    expect(view).toMatchObject({ isAuthor: false, points: { totalPoints: 0, currentStreak: 0 }, continueLearning: null, courses: [] });
  });

  it("shows the same progress, Continue lesson and points as My learning", async () => {
    const course = await buildLearnerCourse({ db, key: "intro" });
    const learner = await newLearner({ db, id: "learner-1" });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 + 1000 });

    const view = await signedIn({ actor: learner, courseIds: [course.courseId], now: T0 + 2000 });
    const myLearning = await getMyLearning({ db, actor: learner, now: T0 + 2000 });
    const mine = myLearning.inProgress[0]!;
    expect(view.courses).toEqual([
      {
        courseId: course.courseId,
        lessonCount: mine.lessonCount,
        completedCount: mine.completedCount,
        completedLessonIds: [course.documentId],
        percentDone: mine.percentDone,
        examEnabled: true,
        examStatus: "locked",
        certificate: null,
        continueLessonId: mine.continueLessonId,
      },
    ]);
    expect(mine).toMatchObject({ lessonCount: 3, completedCount: 1, percentDone: 33 });
    expect(view.continueLearning).toEqual({
      courseId: course.courseId,
      title: mine.title,
      coverUrl: mine.coverUrl,
      lessonId: mine.continueLessonId,
      href: mine.continueHref,
      percentDone: 33,
    });
    // The quiz after the finished reading, at its public page, not its old player address (one hop fewer).
    expect(view.continueLearning!.href).toBe(publicLessonPath({ courseId: course.courseId, lessonId: course.quizId }));
    expect(view.points).toEqual({ totalPoints: myLearning.points!.totalPoints, currentStreak: myLearning.points!.currentStreak });
    expect(view.points!.totalPoints).toBeGreaterThan(0);
    expect(view.points!.currentStreak).toBe(1);
  });

  it("lists the done lessons in outline order, this learner's only, and leaves My learning as it was", async () => {
    const course = await buildLearnerCourse({ db, key: "intro" });
    const learner = await newLearner({ db, id: "learner-1" });
    const other = await newLearner({ db, id: "learner-2" });
    const files = createMemoryFileStore().store;
    // Done in the reverse of the outline's order.
    await openLesson({ files, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 + 1000 });
    await carryOver({ db, actor: learner, input: { lessonIds: [course.videoId] }, now: T0 + 2000 });
    await openLesson({ files, db, actor: other, courseId: course.courseId, lessonId: course.videoId, now: T0 });

    const mine = await signedIn({ actor: learner, courseIds: [course.courseId], now: T0 + HOUR });
    expect(mine.courses[0]).toMatchObject({ completedCount: 2, completedLessonIds: [course.videoId, course.documentId] });
    const theirs = await signedIn({ actor: other, courseIds: [course.courseId], now: T0 + HOUR });
    expect(theirs.courses[0]).toMatchObject({ completedCount: 0, completedLessonIds: [] });
    const myLearning = await getMyLearning({ db, actor: learner, now: T0 + HOUR });
    expect(myLearning.inProgress[0]).not.toHaveProperty("completedLessonIds");
  });

  it("drops a done lesson the author removed, so the ids still match the count", async () => {
    const course = await buildLearnerCourse({ db, key: "intro" });
    const learner = await newLearner({ db, id: "learner-1" });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 + 1000 });
    await removeLessonAsAuthor({ db, lessonId: course.documentId });

    const view = await signedIn({ actor: learner, courseIds: [course.courseId], now: T0 + HOUR });
    expect(view.courses[0]).toMatchObject({ lessonCount: 2, completedCount: 0, completedLessonIds: [] });
  });

  it("returns nothing for drafts, unknown ids, courses not started and another learner's courses", async () => {
    const mine = await buildLearnerCourse({ db, key: "mine" });
    const theirs = await buildLearnerCourse({ db, key: "theirs" });
    const draft = await buildLearnerCourse({ db, key: "draft", publish: false });
    const notStarted = await buildLearnerCourse({ db, key: "not-started" });
    const learner = await newLearner({ db, id: "learner-1" });
    const other = await newLearner({ db, id: "learner-2" });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: mine.courseId, lessonId: mine.videoId, now: T0 });
    await openLesson({ files: createMemoryFileStore().store, db, actor: other, courseId: theirs.courseId, lessonId: theirs.videoId, now: T0 });

    const view = await signedIn({
      actor: learner,
      courseIds: [draft.courseId, theirs.courseId, notStarted.courseId, "01890000-0000-7000-8000-000000000000", mine.courseId],
    });
    expect(view.courses.map((item) => item.courseId)).toEqual([mine.courseId]);
    expect(view.continueLearning?.courseId).toBe(mine.courseId);
  });

  it("leaves out a started course the learner may not study (a draft, which no learner can start today)", async () => {
    const draft = await buildLearnerCourse({ db, key: "draft", publish: false });
    const learner = await newLearner({ db, id: "learner-1" });
    await db.insert(courseProgress).values({ userId: "learner-1", courseId: draft.courseId, startedAt: T0, lastActivityAt: T0 });
    expect(await signedIn({ actor: learner, courseIds: [draft.courseId] })).toMatchObject({ courses: [], continueLearning: null });
  });

  it("keeps an unpublished course the learner started, in the order asked, once per id", async () => {
    const first = await buildLearnerCourse({ db, key: "first" });
    const second = await buildLearnerCourse({ db, key: "second" });
    const learner = await newLearner({ db, id: "learner-1" });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: first.courseId, lessonId: first.videoId, now: T0 });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: second.courseId, lessonId: second.videoId, now: T0 + 1000 });
    await unpublish({ db, courseId: first.courseId });

    const view = await signedIn({
      actor: learner,
      courseIds: [first.courseId, second.courseId, first.courseId],
      now: T0 + 2000,
    });
    expect(view.courses.map((item) => item.courseId)).toEqual([first.courseId, second.courseId]);
    // The most recently active course in progress is the one to resume.
    expect(view.continueLearning).toMatchObject({ courseId: second.courseId, lessonId: second.videoId });
  });

  it("follows the exam page's state: ready once lessons are done, passed after a pass, and Continue moves on", async () => {
    const { course, learner, userId } = await newExamLearner({ db, key: "exam-course", userId: "learner-1" });
    const other = await buildLearnerCourse({ db, key: "other" });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: other.courseId, lessonId: other.videoId, now: T0 });
    await finishLessons({ db, actor: learner, course, now: T0 + 1000 });

    const ready = await signedIn({ actor: learner, courseIds: [course.courseId], now: T0 + 2000 });
    expect(ready.courses[0]).toMatchObject({ examStatus: "ready", percentDone: 100 });

    await setCertificateName({ db, userId, now: T0 + 3000 });
    const started = await startExam({ db, actor: learner, courseId: course.courseId, now: T0 + 4000 });
    expect((await signedIn({ actor: learner, courseIds: [course.courseId], now: T0 + 5000 })).courses[0]?.examStatus).toBe("open");

    await answerTry({ db, actor: learner, view: started, right: started.questionsPerTry, now: T0 + 6000 });
    await submitExam({ db, actor: learner, input: { courseId: course.courseId, tryId: started.openTry!.id }, now: T0 + 7000 });
    const passed = await signedIn({ actor: learner, courseIds: [course.courseId], now: T0 + 8000 });
    expect(passed.courses[0]?.examStatus).toBe("passed");
    // The finished course is no longer the one to resume.
    expect(passed.continueLearning?.courseId).toBe(other.courseId);
  });

  it("gives a course with the exam off a certificate state and no exam state, read only (M21)", async () => {
    const course = await buildLearnerCourse({ db, key: "no-exam", examEnabled: false });
    const unverified = await newLearner({ db, id: "learner-1", emailVerified: false });
    await openLesson({ files: createMemoryFileStore().store, db, actor: unverified, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    const certificateOf = async (actor: Actor) => {
      const view = await signedIn({ actor, courseIds: [course.courseId], now: T0 + HOUR });
      expect(view.courses[0]).toMatchObject({ examEnabled: false, examStatus: null });
      return view.courses[0]!.certificate;
    };
    expect(await certificateOf(unverified)).toEqual({ state: "locked", certificateId: null });

    await finishLessons({ db, actor: unverified, course, now: T0 });
    const before = await snapshot();
    expect(await certificateOf(unverified)).toEqual({ state: "needs_name", certificateId: null });
    expect(await snapshot()).toBe(before);
    await setCertificateName({ db, userId: "learner-1", now: T0 });
    expect(await certificateOf(unverified)).toEqual({ state: "verify_email", certificateId: null });
    const verified = learnerActor({ userId: "learner-1", emailVerified: true });
    expect(await certificateOf(verified)).toEqual({ state: "ready", certificateId: null });
    const claimed = await claimCertificate({ db, actor: verified, input: { courseId: course.courseId }, now: T0 + HOUR });
    expect(await certificateOf(verified)).toEqual({ state: "issued", certificateId: claimed.id });
  });

  it("writes nothing: no owed points paid, no missing profile made; My learning still pays them", async () => {
    const course = await buildLearnerCourse({ db, key: "intro" });
    const unverified = await newLearner({ db, id: "learner-1", emailVerified: false });
    await openLesson({ files: createMemoryFileStore().store, db, actor: unverified, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    await completeDocument({ db, actor: unverified, lessonId: course.documentId, now: T0 + 1000 });
    // The learner verifies their email: points earned before are owed, and no profile row exists yet.
    const verified = learnerActor({ userId: "learner-1", emailVerified: true });
    expect(await isReplayOwed({ db, actor: verified })).toBe(true);

    const before = await snapshot();
    const view = await signedIn({ actor: verified, courseIds: [course.courseId], now: T0 + 2000 });
    expect(await snapshot()).toBe(before);
    expect(view).toMatchObject({ profile: null, points: { totalPoints: 0 }, courses: [{ courseId: course.courseId, completedCount: 1 }] });
    expect(await isReplayOwed({ db, actor: verified })).toBe(true);

    // My learning pays them as before, and then the summary shows the same total.
    const myLearning = await getMyLearning({ db, actor: verified, now: T0 + 3000 });
    expect(myLearning.points!.totalPoints).toBeGreaterThan(0);
    expect((await signedIn({ actor: verified, courseIds: [], now: T0 + 4000 })).points?.totalPoints).toBe(myLearning.points!.totalPoints);
  });

  it("shows an author nothing of their own course: a preview is no progress", async () => {
    const course = await buildLearnerCourse({ db, key: "intro" });
    await openLesson({ files: createMemoryFileStore().store, db, actor: AUTHOR, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    expect(await signedIn({ actor: AUTHOR, courseIds: [course.courseId] })).toMatchObject({ isAuthor: true, points: { totalPoints: 0, currentStreak: 0 }, continueLearning: null, courses: [], ownedCourseIds: [course.courseId] });
    // Someone else's ask for the same course: not theirs.
    const learner = await newLearner({ db, id: "learner-1" });
    expect(await signedIn({ actor: learner, courseIds: [course.courseId] })).toMatchObject({ ownedCourseIds: [] });
  });
});

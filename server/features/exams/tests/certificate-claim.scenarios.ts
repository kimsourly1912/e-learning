// The exam switch (M21, decision 0057), written once and run on SQLite (certificate-claim.service.test.ts) and on local
// D1 (certificate-claim.d1.test.ts): certificate.claim for a course with the exam off (its batch of course finish,
// guarded certificate and points), and the exam refused while the switch is off. Every test uses its own course and
// user ids, so one database can hold them all.
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { courses } from "#server/db/schema/courses";
import { examTries } from "#server/db/schema/exams";
import { pointEvents, userBadges } from "#server/db/schema/points";
import { courseProgress } from "#server/db/schema/progress";
import { verifyCertificate } from "#server/features/certificates";
import { claimCertificate } from "#server/features/exams/certificate-claim.service";
import { closeExpiredTries, getExam, issueWaitingCertificates, saveExamAnswer, startExam, submitExam } from "#server/features/exams/exams.service";
import { carryOver } from "#server/features/progress/progress.service";
import { newLearner, unpublish } from "#server/features/progress/tests/fixtures";
import type { Db } from "#server/utils/db";
import {
  answerTry,
  AUTHOR,
  certificatesOf,
  courseDonePoints,
  errorOf,
  finishLessons,
  HOUR,
  learnerActor,
  newExamLearner,
  SECOND,
  setCertificateName,
  setExamEnabled,
  T0,
  triesOf,
} from "./fixtures";

interface RacingDbOptions {
  db: Db;
  before: () => Promise<void>;
}

/** A Db whose next batch first runs `before`, as if another request committed between the service's reads and its batch. */
function racingDb(options: RacingDbOptions): Db {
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

export function defineClaimTests(getDb: () => Db) {
  let counter = 0;

  interface ClaimSetup {
    /** The course's exam switch. Default: off. */
    examEnabled?: boolean;
    emailVerified?: boolean;
    /** Finish every visible lesson. Default: true. */
    finish?: boolean;
    /** Save a certificate name. Default: true. */
    name?: boolean;
  }

  async function setup(options: ClaimSetup = {}) {
    const { examEnabled = false, emailVerified = true, finish = true, name = true } = options;
    counter += 1;
    const db = getDb();
    const { course, learner, userId } = await newExamLearner({
      db,
      key: `claim-course-${counter}`,
      userId: `claim-learner-${counter}`,
      emailVerified,
      examEnabled,
    });
    if (finish) await finishLessons({ db, actor: learner, course, now: T0 });
    else await carryOver({ db, actor: learner, input: { lessonIds: [course.videoId] }, now: T0 });
    if (name) await setCertificateName({ db, userId, now: T0 });
    return { db, course, learner, userId, courseId: course.courseId };
  }

  interface FinishedAtOptions {
    db: Db;
    userId: string;
    courseId: string;
  }

  async function finishedAt(options: FinishedAtOptions) {
    const { db, userId, courseId } = options;
    const row = await db.select({ completedAt: courseProgress.completedAt }).from(courseProgress).where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, courseId))).get();
    return row?.completedAt ?? null;
  }

  interface NothingWrittenOptions {
    db: Db;
    userId: string;
    courseId: string;
  }

  async function nothingWritten(options: NothingWrittenOptions) {
    const { db, userId, courseId } = options;
    expect(await certificatesOf({ db, userId })).toEqual([]);
    expect(await courseDonePoints({ db, userId })).toEqual([]);
    expect(await finishedAt({ db, userId, courseId })).toBeNull();
  }

  it("a claim, in one batch: the course finished, one certificate without a try, 100 points, the course badge and a streak day", async () => {
    const { db, learner, userId, courseId } = await setup();
    const claimed = await claimCertificate({ db, actor: learner, input: { courseId }, now: T0 + HOUR });

    const [certificate] = await certificatesOf({ db, userId });
    expect(certificate).toMatchObject({ id: claimed.id, courseId, examTryId: null, fullName: "Dara Sok", courseTitle: "Intro to SQL", issuedAt: T0 + HOUR, version: 1 });
    expect(claimed).toEqual({ id: certificate!.id, fullName: "Dara Sok", courseTitle: "Intro to SQL", issuedAt: T0 + HOUR });
    expect(await finishedAt({ db, userId, courseId })).toBe(T0 + HOUR);
    expect(await courseDonePoints({ db, userId })).toEqual([{ points: 100, itemKey: courseId }]);
    const badges = await db.select({ badge: userBadges.badge }).from(userBadges).where(eq(userBadges.userId, userId)).all();
    expect(badges.map((row) => row.badge).sort()).toEqual(["first_course", "first_lesson"]);
    const streakDays = await db.select().from(pointEvents).where(and(eq(pointEvents.userId, userId), eq(pointEvents.reason, "streak_day"))).all();
    expect(streakDays).toHaveLength(1);
    expect(await verifyCertificate({ db, id: claimed.id })).toMatchObject({ earnedBy: "lessons", courseTitle: "Intro to SQL" });
  });

  it("a second claim returns the same certificate and pays nothing more; two at once give one", async () => {
    const { db, learner, userId, courseId } = await setup();
    const [first, second] = await Promise.all([
      claimCertificate({ db, actor: learner, input: { courseId }, now: T0 + HOUR }),
      claimCertificate({ db, actor: learner, input: { courseId }, now: T0 + HOUR }),
    ]);
    expect(second.id).toBe(first.id);
    // Also once the author turned the exam on: the certificate stays the learner's.
    await setExamEnabled({ db, courseId, examEnabled: true });
    const again = await claimCertificate({ db, actor: learner, input: { courseId }, now: T0 + 2 * HOUR });
    expect(again).toEqual(first);
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
  });

  it("refuses a course the learner may not study: 404 COURSE_NOT_FOUND", async () => {
    const { db, learner, userId, courseId } = await setup();
    expect(await errorOf(claimCertificate({ db, actor: learner, input: { courseId: "0190a1b2-0000-7000-8000-00000000dead" }, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    // Unpublished and never started by this learner.
    const stranger = await newLearner({ db, id: `claim-stranger-${counter}` });
    await unpublish({ db, courseId });
    expect(await errorOf(claimCertificate({ db, actor: stranger, input: { courseId }, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    // The learner who started it may still claim it.
    expect((await claimCertificate({ db, actor: learner, input: { courseId }, now: T0 })).id).toBeDefined();
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
  });

  it("refuses a course with the exam on: 409 CERTIFICATE_NEEDS_EXAM, before any other rule", async () => {
    const { db, learner, userId, courseId } = await setup({ examEnabled: true, name: false });
    expect(await errorOf(claimCertificate({ db, actor: learner, input: { courseId }, now: T0 }))).toMatchObject({ code: "CERTIFICATE_NEEDS_EXAM", status: 409 });
    await nothingWritten({ db, userId, courseId });
  });

  it("refuses while lessons are left: 409 CERTIFICATE_LESSONS_LEFT with the count", async () => {
    const { db, learner, userId, courseId } = await setup({ finish: false });
    expect(await errorOf(claimCertificate({ db, actor: learner, input: { courseId }, now: T0 }))).toMatchObject({ code: "CERTIFICATE_LESSONS_LEFT", status: 409, data: { lessonsLeft: 2 } });
    await nothingWritten({ db, userId, courseId });
  });

  it("refuses without a certificate name: 409 CERTIFICATE_NAME_REQUIRED", async () => {
    const { db, learner, userId, courseId } = await setup({ name: false });
    expect(await errorOf(claimCertificate({ db, actor: learner, input: { courseId }, now: T0 }))).toMatchObject({ code: "CERTIFICATE_NAME_REQUIRED", status: 409 });
    await nothingWritten({ db, userId, courseId });
  });

  it("refuses an unverified email: 403 EMAIL_NOT_VERIFIED", async () => {
    const { db, learner, userId, courseId } = await setup({ emailVerified: false });
    expect(await errorOf(claimCertificate({ db, actor: learner, input: { courseId }, now: T0 }))).toMatchObject({ code: "EMAIL_NOT_VERIFIED", status: 403 });
    await nothingWritten({ db, userId, courseId });
  });

  it("the author turning the exam on during a claim makes it fail with 409 and writes nothing", async () => {
    const { db, learner, userId, courseId } = await setup();
    const racing = racingDb({
      db,
      before: async () => {
      await db.update(courses).set({ examEnabled: true }).where(eq(courses.id, courseId));
    },
    });
    expect(await errorOf(claimCertificate({ db: racing, actor: learner, input: { courseId }, now: T0 }))).toMatchObject({ code: "CERTIFICATE_NEEDS_EXAM", status: 409 });
    await nothingWritten({ db, userId, courseId });
  });

  it("links the learner's earlier passed try; a verify then says the exam", async () => {
    const { db, userId, courseId } = await setup({ examEnabled: true, emailVerified: false });
    const unverified = learnerActor({ userId, emailVerified: false });
    const started = await startExam({ db, actor: unverified, courseId, now: T0 });
    await answerTry({ db, actor: unverified, view: started, right: 10, now: T0 + SECOND });
    const passed = await submitExam({ db, actor: unverified, input: { courseId, tryId: started.openTry!.id }, now: T0 + 2 * SECOND });
    expect(passed).toMatchObject({ status: "passed", certificate: null, certificatePending: "verify_email" });

    await setExamEnabled({ db, courseId, examEnabled: false });
    const verified = learnerActor({ userId, emailVerified: true });
    // Verifying issues nothing for a course whose exam is off now: the learner claims it.
    expect(await issueWaitingCertificates({ db, actor: verified, now: T0 + HOUR })).toEqual({ issued: 0 });
    const claimed = await claimCertificate({ db, actor: verified, input: { courseId }, now: T0 + HOUR });
    expect((await certificatesOf({ db, userId }))[0]).toMatchObject({ id: claimed.id, examTryId: started.openTry!.id });
    expect(await verifyCertificate({ db, id: claimed.id })).toMatchObject({ earnedBy: "exam" });
  });

  it("the exam page, start, save and submit answer 404 COURSE_HAS_NO_EXAM while the exam is off, for the author too", async () => {
    const { db, learner, courseId } = await setup();
    const calls = [
      () => getExam({ db, actor: learner, courseId, now: T0 }),
      () => startExam({ db, actor: learner, courseId, now: T0 }),
      () => submitExam({ db, actor: learner, input: { courseId, tryId: "0190a1b2-0000-7000-8000-00000000beef" }, now: T0 }),
      () => getExam({ db, actor: AUTHOR, courseId, now: T0 }),
    ];
    for (const call of calls) {
      expect(await errorOf(call())).toMatchObject({ code: "COURSE_HAS_NO_EXAM", status: 404 });
    }
  });

  it("a try left open when the exam is turned off: no saves, no submit, and the sweep closes it finishing nothing", async () => {
    const { db, learner, userId, courseId } = await setup({ examEnabled: true });
    const started = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view: started, right: 10, now: T0 + SECOND });
    await setExamEnabled({ db, courseId, examEnabled: false });

    const tryId = started.openTry!.id;
    const answer = { type: "single" as const, choiceId: "x" };
    expect(await errorOf(saveExamAnswer({ db, actor: learner, input: { tryId, position: 1, answer }, now: T0 + 2 * SECOND }))).toMatchObject({ code: "COURSE_HAS_NO_EXAM", status: 404 });
    expect(await errorOf(submitExam({ db, actor: learner, input: { courseId, tryId }, now: T0 + 2 * SECOND }))).toMatchObject({ code: "COURSE_HAS_NO_EXAM" });

    await closeExpiredTries({ db, now: started.openTry!.deadlineAt + HOUR });
    expect(await triesOf({ db, userId })).toEqual([{ tryNumber: 1, status: "passed", closedBy: "deadline", closedAt: started.openTry!.deadlineAt, scorePercent: 100 }]);
    await nothingWritten({ db, userId, courseId });
    // The pass is kept: a claim links it.
    const claimed = await claimCertificate({ db, actor: learner, input: { courseId }, now: T0 + 2 * HOUR });
    expect((await certificatesOf({ db, userId }))[0]).toMatchObject({ id: claimed.id, examTryId: tryId });
  });

  it("a learner who claimed while the exam was off gets nothing new from a later pass", async () => {
    const { db, learner, userId, courseId } = await setup();
    const claimed = await claimCertificate({ db, actor: learner, input: { courseId }, now: T0 });
    await setExamEnabled({ db, courseId, examEnabled: true });
    const started = await startExam({ db, actor: learner, courseId, now: T0 + HOUR });
    await answerTry({ db, actor: learner, view: started, right: 10, now: T0 + HOUR + SECOND });
    const passed = await submitExam({ db, actor: learner, input: { courseId, tryId: started.openTry!.id }, now: T0 + HOUR + 2 * SECOND });
    expect(passed).toMatchObject({ status: "passed", certificate: { id: claimed.id } });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
    expect(await finishedAt({ db, userId, courseId })).toBe(T0);
    const tries = await db.select({ status: examTries.status }).from(examTries).where(eq(examTries.userId, userId)).all();
    expect(tries).toEqual([{ status: "passed" }]);
  });
}

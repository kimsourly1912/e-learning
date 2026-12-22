// Author stats on SQLite built from the real migrations: real learners' progress and exam tries, made by the features'
// own services.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { courses } from "#server/db/schema/courses";
import { deleteAccount } from "#server/features/accounts/accounts.service";
import { startExam, submitExam } from "#server/features/exams/exams.service";
import { answerTry, finishLessons, setCertificateName } from "#server/features/exams/tests/fixtures";
import { carryOver } from "#server/features/progress/progress.service";
import { buildLearnerCourse, newLearner, T0 } from "#server/features/progress/tests/fixtures";
import type { BuiltCourse } from "#server/features/progress/tests/fixtures";
import { getStatsOverview } from "#server/features/stats/stats.service";
import { insertTestAuthor } from "#server/testing/users";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

interface TakeTryOptions {
  actor: Actor;
  course: BuiltCourse;
  right: number;
  now: number;
}

async function takeTry(options: TakeTryOptions) {
  const { actor, course, right, now } = options;
  const started = await startExam({ db, actor, courseId: course.courseId, now });
  await answerTry({ db, actor, view: started, right, now: now + 1000 });
  await submitExam({ db, actor, input: { courseId: course.courseId, tryId: started.openTry!.id }, now: now + 2000 });
}

interface ReadyForExamOptions {
  actor: Actor & { kind: "user" };
  course: BuiltCourse;
  now: number;
}

async function readyForExam(options: ReadyForExamOptions) {
  const { actor, course, now } = options;
  await finishLessons({ db, actor, course, now });
  await setCertificateName({ db, userId: actor.userId, now });
}

describe("stats.overview", () => {
  it("counts learners, done lessons and closed tries per course and in total, each learner once in the totals", async () => {
    const courseA = await buildLearnerCourse({ db, key: "stats-a" });
    const courseB = await buildLearnerCourse({ db, key: "stats-b" });
    const draft = await buildLearnerCourse({ db, key: "stats-draft", publish: false });
    const passer = (await newLearner({ db, id: "stats-passer" })) as Actor & { kind: "user" };
    const opener = (await newLearner({ db, id: "stats-opener" })) as Actor & { kind: "user" };
    const watcher = (await newLearner({ db, id: "stats-watcher" })) as Actor & { kind: "user" };

    // The passer fails course A once, then passes it, and passes course B at the first try.
    await readyForExam({ actor: passer, course: courseA, now: T0 });
    await takeTry({ actor: passer, course: courseA, right: 0, now: T0 + 10_000 });
    await takeTry({ actor: passer, course: courseA, right: 10, now: T0 + 20_000 });
    await finishLessons({ db, actor: passer, course: courseB, now: T0 + 30_000 });
    await takeTry({ actor: passer, course: courseB, right: 10, now: T0 + 40_000 });
    // The opener finishes course A's lessons and leaves a try open (not counted in the rate).
    await finishLessons({ db, actor: opener, course: courseA, now: T0 });
    await setCertificateName({ db, userId: opener.userId, now: T0 });
    await startExam({ db, actor: opener, courseId: courseA.courseId, now: T0 + 50_000 });
    // The watcher carried over one video of course A.
    await carryOver({ db, actor: watcher, input: { lessonIds: [courseA.videoId] }, now: T0 });

    const stats = await getStatsOverview({ db, actorId: "author-1" });
    const row = (courseId: string) => stats.courses.find((course) => course.courseId === courseId);
    expect(row(courseA.courseId)).toMatchObject({ status: "published", learners: 3, lessonCompletions: 7, passedTries: 1, closedTries: 2, passRatePercent: 50, passedLearners: 1 });
    expect(row(courseB.courseId)).toMatchObject({ learners: 1, lessonCompletions: 3, passedTries: 1, closedTries: 1, passRatePercent: 100, passedLearners: 1 });
    expect(row(draft.courseId)).toMatchObject({ status: "draft", learners: 0, lessonCompletions: 0, closedTries: 0, passRatePercent: null, passedLearners: 0 });
    expect(stats.totals).toEqual({ learners: 3, lessonCompletions: 10, passedTries: 2, closedTries: 3, passRatePercent: 67, passedLearners: 1 });
    // Counts only: no learner id anywhere in the payload.
    expect(JSON.stringify(stats)).not.toMatch(/stats-(passer|opener|watcher)/);
  });

  it("shows an author only their own courses, in the rows and in the totals (M27)", async () => {
    const mine = await buildLearnerCourse({ db, key: "stats-mine" });
    const theirs = await buildLearnerCourse({ db, key: "stats-theirs" });
    await insertTestAuthor({ db, id: "author-2" });
    await db.update(courses).set({ ownerId: "author-2" }).where(eq(courses.id, theirs.courseId));
    const learner = await newLearner({ db, id: "stats-both" });
    await finishLessons({ db, actor: learner, course: mine, now: T0 });
    await carryOver({ db, actor: learner, input: { lessonIds: [theirs.videoId] }, now: T0 });

    const own = await getStatsOverview({ db, actorId: "author-1" });
    expect(own.courses.map((course) => course.courseId)).toEqual([mine.courseId]);
    expect(own.totals).toMatchObject({ learners: 1, lessonCompletions: 3 });
    const other = await getStatsOverview({ db, actorId: "author-2" });
    expect(other.courses.map((course) => course.courseId)).toEqual([theirs.courseId]);
    expect(other.totals).toMatchObject({ learners: 1, lessonCompletions: 1 });
  });

  it("a deleted learner drops out of every number", async () => {
    const course = await buildLearnerCourse({ db, key: "stats-delete" });
    const stayer = (await newLearner({ db, id: "stats-stayer" })) as Actor & { kind: "user" };
    const leaver = (await newLearner({ db, id: "stats-leaver" })) as Actor & { kind: "user" };
    await readyForExam({ actor: stayer, course, now: T0 });
    await takeTry({ actor: stayer, course, right: 0, now: T0 + 10_000 });
    await readyForExam({ actor: leaver, course, now: T0 });
    await takeTry({ actor: leaver, course, right: 10, now: T0 + 10_000 });
    expect((await getStatsOverview({ db, actorId: "author-1" })).totals).toMatchObject({ learners: 2, lessonCompletions: 6, closedTries: 2, passRatePercent: 50, passedLearners: 1 });

    await deleteAccount({ db, actor: { ...leaver, signedInAt: T0 }, requestId: null, now: T0 + 60_000, afterCommit: () => {} });
    expect((await getStatsOverview({ db, actorId: "author-1" })).totals).toEqual({ learners: 1, lessonCompletions: 3, passedTries: 0, closedTries: 1, passRatePercent: 0, passedLearners: 0 });
  });

  it("is all zeros with no courses", async () => {
    expect(await getStatsOverview({ db, actorId: "author-1" })).toEqual({
      courses: [],
      totals: { learners: 0, lessonCompletions: 0, passedTries: 0, closedTries: 0, passRatePercent: null, passedLearners: 0 },
    });
  });
});

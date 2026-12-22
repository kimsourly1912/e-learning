// The points tests, written once and run on SQLite (points.service.test.ts) and on local D1 (points.d1.test.ts):
// the guarded upserts are the part of the design where the two engines and their drivers could differ
// (data-model.md "Check during the first build step"). Each test uses its own user ids, so one database can
// hold them all.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { asc, eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { learnerStats, pointEvents, userBadges, weeklyPoints } from "#server/db/schema/points";
import { getPointsSummary, pointAwardSteps, pointReplaySteps } from "#server/features/points/points.service";
import { LESSON_AWARDS_PER_DAY } from "#server/features/points/points.rules";
import type { LearningReason, ReplayAward } from "#server/features/points/points.rules";
import { insertTestUser } from "#server/testing/users";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { cambodiaWeekStart } from "#server/utils/time";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Friday 11 Dec 2026, 10:00 in Cambodia. */
export const DAY_1 = Date.parse("2026-12-11T03:00:00Z");

/** How many of the capped lessons in the cap test are quiz lessons. */
const QUIZZES_IN_CAP = 5;

const REBUILD_SQL = readFileSync(resolve(import.meta.dirname, "../../../../scripts/rebuild-point-totals.sql"), "utf8");

/** Someone else's course, unless a test says otherwise. */
const COURSE_OWNER = "course-owner";

interface LearnerOptions {
  userId: string;
  emailVerified?: boolean;
}

function learner(options: LearnerOptions): Actor {
  const { userId, emailVerified = true } = options;
  return { kind: "user", userId, emailVerified, isAdmin: false, isAuthor: false };
}

interface AwardOptions {
  db: Db;
  userId: string;
  reason?: LearningReason;
  itemKey: string;
  now: number;
  emailVerified?: boolean;
  courseOwnerId?: string;
  payStreak?: boolean;
}

export async function award(options: AwardOptions) {
  const { db, userId, reason = "lesson_done", itemKey, now, emailVerified = true, courseOwnerId = COURSE_OWNER, payStreak } = options;
  const steps = pointAwardSteps({ db, actor: learner({ userId, emailVerified }), courseOwnerId, reason, itemKey, now, payStreak });
  await runBatch({ db, steps });
}

async function replay(options: { db: Db; userId: string; awards: ReplayAward[]; now: number }) {
  const { db, userId, awards, now } = options;
  const steps = pointReplaySteps({ db, actor: learner({ userId }), awards, now });
  if (steps.length > 0) await runBatch({ db, steps });
}

interface PointsOfOptions {
  db: Db;
  userId: string;
}

export async function pointsOf(options: PointsOfOptions) {
  const { db, userId } = options;
  const [events, weeks, stats, badges] = await Promise.all([
    db
      .select({ reason: pointEvents.reason, itemKey: pointEvents.itemKey, points: pointEvents.points })
      .from(pointEvents)
      .where(eq(pointEvents.userId, userId))
      .orderBy(asc(pointEvents.createdAt), asc(pointEvents.reason), asc(pointEvents.itemKey))
      .all(),
    db.select().from(weeklyPoints).where(eq(weeklyPoints.userId, userId)).orderBy(asc(weeklyPoints.weekStart)).all(),
    db.select().from(learnerStats).where(eq(learnerStats.userId, userId)).get(),
    db
      .select({ badge: userBadges.badge, awardedAt: userBadges.awardedAt })
      .from(userBadges)
      .where(eq(userBadges.userId, userId))
      .orderBy(asc(userBadges.badge))
      .all(),
  ]);
  return { events, weeks, stats, badges };
}

/** Runs scripts/rebuild-point-totals.sql statement by statement, as `wrangler d1 execute --file` does. */
export async function runRebuildScript(db: Db) {
  const statements = REBUILD_SQL.replace(/^--.*$/gm, "")
    .split(/;\s*$/m)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  expect(statements).toHaveLength(4);
  for (const statement of statements) await db.run(sql.raw(statement));
}

export function definePointsTests(getDb: () => Db) {
  interface NewLearnerOptions {
    id: string;
    emailVerified?: boolean;
  }

  async function newLearner(options: NewLearnerOptions) {
    const { id, emailVerified = true } = options;
    await insertTestUser({ db: getDb(), id, emailVerified });
    return id;
  }

  it("pays an award once: the same award twice, one after the other or at once, moves totals once", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "once" });
    await award({ db, userId, itemKey: "lesson-a", now: DAY_1 });
    await award({ db, userId, itemKey: "lesson-a", now: DAY_1 + 1000 });
    await Promise.all([
      award({ db, userId, itemKey: "lesson-a", now: DAY_1 + 2000 }),
      award({ db, userId, itemKey: "lesson-a", now: DAY_1 + 2000 }),
    ]);

    const { events, weeks, stats } = await pointsOf({ db, userId });
    expect(events).toEqual([
      { reason: "lesson_done", itemKey: "lesson-a", points: 5 },
      { reason: "streak_day", itemKey: "2026-12-11", points: 5 },
    ]);
    expect(weeks).toEqual([{ userId, weekStart: "2026-12-07", points: 10, reachedAt: DAY_1 }]);
    expect(stats).toMatchObject({ totalPoints: 10, totalReachedAt: DAY_1, currentStreak: 1, longestStreak: 1, lastActiveDate: "2026-12-11" });
  });

  it("pays each reason its own value and keeps reasons apart for the same item", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "values" });
    await award({ db, userId, reason: "lesson_done", itemKey: "same-id", now: DAY_1 });
    await award({ db, userId, reason: "quiz_first_pass", itemKey: "same-id", now: DAY_1 + 1 });
    await award({ db, userId, reason: "course_done", itemKey: "course-1", now: DAY_1 + 2 });

    const { events, stats } = await pointsOf({ db, userId });
    expect(events.map((event) => [event.reason, event.points])).toEqual([
      ["lesson_done", 5],
      ["streak_day", 5],
      ["quiz_first_pass", 20],
      ["course_done", 100],
    ]);
    expect(stats).toMatchObject({ totalPoints: 130, totalReachedAt: DAY_1 + 2, currentStreak: 1 });
  });

  it("adds one streak day for two learning actions in the same second", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "same-second" });
    await award({ db, userId, itemKey: "warm-up", now: DAY_1 - DAY_MS });
    await Promise.all([
      award({ db, userId, itemKey: "lesson-a", now: DAY_1 }),
      award({ db, userId, reason: "quiz_first_pass", itemKey: "lesson-b", now: DAY_1 }),
    ]);

    const { events, stats } = await pointsOf({ db, userId });
    expect(events.filter((event) => event.reason === "streak_day").map((event) => event.itemKey)).toEqual([
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(stats).toMatchObject({ totalPoints: 5 + 5 + 5 + 20 + 5, currentStreak: 2, longestStreak: 2, lastActiveDate: "2026-12-11" });
  });

  it("counts the streak by Cambodia days across midnight, and starts again after a missed day", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "midnight" });
    // 23:59:59 and 00:00:00 in Cambodia: the same UTC day (Dec 10), two Cambodia days.
    await award({ db, userId, itemKey: "late", now: Date.parse("2026-12-10T16:59:59Z") });
    await award({ db, userId, itemKey: "early", now: Date.parse("2026-12-10T17:00:00Z") });
    // Two actions on one UTC day (Dec 11) that are both Cambodia's Dec 11: one more day, not two.
    await award({ db, userId, itemKey: "morning", now: Date.parse("2026-12-11T01:00:00Z") });
    expect((await pointsOf({ db, userId })).stats).toMatchObject({ currentStreak: 2, longestStreak: 2, lastActiveDate: "2026-12-11" });

    // Dec 12 missed; Dec 13 starts a new streak and keeps the longest.
    await award({ db, userId, itemKey: "after-gap", now: Date.parse("2026-12-13T02:00:00Z") });
    const { events, stats } = await pointsOf({ db, userId });
    expect(stats).toMatchObject({ currentStreak: 1, longestStreak: 2, lastActiveDate: "2026-12-13" });
    expect(events.filter((event) => event.reason === "streak_day").map((event) => event.itemKey)).toEqual([
      "2026-12-10",
      "2026-12-11",
      "2026-12-13",
    ]);
  });

  it("puts points in the Cambodia week: Sunday 23:59 and Monday 00:00 land in two weeks", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "week-turn" });
    const sundayLate = Date.parse("2026-12-13T16:59:59Z");
    const mondayStart = Date.parse("2026-12-13T17:00:00Z");
    expect([cambodiaWeekStart(sundayLate), cambodiaWeekStart(mondayStart)]).toEqual(["2026-12-07", "2026-12-14"]);
    await award({ db, userId, itemKey: "sunday", now: sundayLate });
    await award({ db, userId, reason: "quiz_first_pass", itemKey: "monday", now: mondayStart });

    const { weeks, stats } = await pointsOf({ db, userId });
    expect(weeks).toEqual([
      { userId, weekStart: "2026-12-07", points: 10, reachedAt: sundayLate },
      { userId, weekStart: "2026-12-14", points: 25, reachedAt: mondayStart },
    ]);
    expect(stats).toMatchObject({ totalPoints: 35, currentStreak: 2 });
  });

  it("adds no streak day when an award is repeated on a later day", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "repeat-later" });
    await award({ db, userId, itemKey: "lesson-a", now: DAY_1 });
    await award({ db, userId, itemKey: "lesson-a", now: DAY_1 + DAY_MS });

    const { events, stats } = await pointsOf({ db, userId });
    expect(events).toHaveLength(2);
    expect(stats).toMatchObject({ totalPoints: 10, currentStreak: 1, lastActiveDate: "2026-12-11" });
  });

  it("never moves the streak back for an action stamped before the last counted day", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "late-commit" });
    await award({ db, userId, itemKey: "day-1", now: DAY_1 });
    await award({ db, userId, itemKey: "day-2", now: DAY_1 + DAY_MS });
    // A request that started on day 1 but committed after day 2's: its lesson pays, the streak stays.
    await award({ db, userId, itemKey: "straggler", now: DAY_1 - DAY_MS });

    const { events, stats } = await pointsOf({ db, userId });
    expect(events.filter((event) => event.reason === "streak_day").map((event) => event.itemKey)).toEqual([
      "2026-12-11",
      "2026-12-12",
    ]);
    expect(stats).toMatchObject({ totalPoints: 25, currentStreak: 2, longestStreak: 2, lastActiveDate: "2026-12-12" });
  });

  it("pays an unverified learner, or a visitor, nothing and writes nothing", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "unverified", emailVerified: false });
    expect(pointAwardSteps({ db, actor: learner({ userId, emailVerified: false }), courseOwnerId: COURSE_OWNER, reason: "lesson_done", itemKey: "x", now: DAY_1 })).toEqual([]);
    expect(pointAwardSteps({ db, actor: { kind: "visitor" }, courseOwnerId: COURSE_OWNER, reason: "lesson_done", itemKey: "x", now: DAY_1 })).toEqual([]);
    await award({ db, userId, itemKey: "lesson-a", now: DAY_1, emailVerified: false });
    await award({ db, userId, reason: "course_done", itemKey: "course-1", now: DAY_1, emailVerified: false });

    expect(await pointsOf({ db, userId })).toEqual({ events: [], weeks: [], stats: undefined, badges: [] });
  });

  it("pays a course's owner nothing for it: a preview never earns points, a streak, a badge or a board place", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "author-preview" });
    expect(pointAwardSteps({ db, actor: learner({ userId }), courseOwnerId: userId, reason: "lesson_done", itemKey: "x", now: DAY_1 })).toEqual([]);
    for (let day = 0; day < 7; day += 1) {
      await award({ db, userId, itemKey: `lesson-${day}`, now: DAY_1 + day * DAY_MS, courseOwnerId: userId });
    }
    await award({ db, userId, reason: "quiz_first_pass", itemKey: "quiz-a", now: DAY_1, courseOwnerId: userId });
    await award({ db, userId, reason: "course_done", itemKey: "course-1", now: DAY_1, courseOwnerId: userId });

    // No ledger row, no weekly or all-time total (so no leaderboard row), no streak, no badge.
    expect(await pointsOf({ db, userId })).toEqual({ events: [], weeks: [], stats: undefined, badges: [] });
    // The same author on another author's course is paid like any learner (M27).
    await award({ db, userId, itemKey: "someone-elses-lesson", now: DAY_1 });
    expect((await pointsOf({ db, userId })).stats).toMatchObject({ totalPoints: 10, currentStreak: 1 });
  });

  it("gives streak_7 on the 7th day in a row, once, even after a second 7-day streak", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "streak-7" });
    for (let day = 0; day < 6; day += 1) await award({ db, userId, itemKey: `first-${day}`, now: DAY_1 + day * DAY_MS });
    expect((await pointsOf({ db, userId })).badges).toEqual([{ badge: "first_lesson", awardedAt: DAY_1 }]);

    const seventhDay = DAY_1 + 6 * DAY_MS;
    await award({ db, userId, itemKey: "first-6", now: seventhDay });
    await award({ db, userId, itemKey: "first-7", now: seventhDay + DAY_MS });
    // A missed day, then seven more.
    for (let day = 9; day < 16; day += 1) await award({ db, userId, itemKey: `second-${day}`, now: DAY_1 + day * DAY_MS });

    const { badges, stats } = await pointsOf({ db, userId });
    expect(badges).toEqual([
      { badge: "first_lesson", awardedAt: DAY_1 },
      { badge: "streak_7", awardedAt: seventhDay },
    ]);
    expect(stats).toMatchObject({ currentStreak: 7, longestStreak: 8 });
  });

  it("gives streak_30 on the 30th day", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "streak-30" });
    for (let day = 0; day < 29; day += 1) await award({ db, userId, itemKey: `l-${day}`, now: DAY_1 + day * DAY_MS });
    expect((await pointsOf({ db, userId })).badges.map((row) => row.badge)).toEqual(["first_lesson", "streak_7"]);
    await award({ db, userId, itemKey: "l-29", now: DAY_1 + 29 * DAY_MS });
    expect((await pointsOf({ db, userId })).badges.map((row) => row.badge)).toEqual(["first_lesson", "streak_30", "streak_7"]);
  });

  it("gives first_lesson for a passed quiz lesson, and first_course and courses_5 for finished courses", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "course-badges" });
    await award({ db, userId, reason: "course_done", itemKey: "course-0", now: DAY_1 });
    expect((await pointsOf({ db, userId })).badges).toEqual([{ badge: "first_course", awardedAt: DAY_1 }]);

    await award({ db, userId, reason: "quiz_first_pass", itemKey: "quiz-lesson", now: DAY_1 + 1 });
    for (let course = 1; course < 4; course += 1) {
      await award({ db, userId, reason: "course_done", itemKey: `course-${course}`, now: DAY_1 + 1 + course });
    }
    // The same course again doesn't count twice.
    await award({ db, userId, reason: "course_done", itemKey: "course-3", now: DAY_1 + 10 });
    expect((await pointsOf({ db, userId })).badges.map((row) => row.badge)).toEqual(["first_course", "first_lesson"]);

    await award({ db, userId, reason: "course_done", itemKey: "course-4", now: DAY_1 + 20 });
    expect((await pointsOf({ db, userId })).badges).toEqual([
      { badge: "courses_5", awardedAt: DAY_1 + 20 },
      { badge: "first_course", awardedAt: DAY_1 },
      { badge: "first_lesson", awardedAt: DAY_1 + 1 },
    ]);
  });

  it("keeps each learner's points apart", async () => {
    const db = getDb();
    const first = await newLearner({ id: "apart-1" });
    const second = await newLearner({ id: "apart-2" });
    await award({ db, userId: first, itemKey: "shared-lesson", now: DAY_1 });
    await award({ db, userId: second, itemKey: "shared-lesson", now: DAY_1 });
    expect((await pointsOf({ db, userId: first })).stats).toMatchObject({ totalPoints: 10 });
    expect((await pointsOf({ db, userId: second })).stats).toMatchObject({ totalPoints: 10 });
  });

  it(`pays at most ${LESSON_AWARDS_PER_DAY} lessons of any kind a Cambodia day; courses aren't capped; the next day pays again`, async () => {
    const db = getDb();
    const userId = await newLearner({ id: "lesson-cap" });
    // Quiz lessons count toward the same cap (M12 review): 15 video or document lessons and 5 quiz lessons fill it.
    for (let lesson = 0; lesson < LESSON_AWARDS_PER_DAY; lesson += 1) {
      const reason = lesson < QUIZZES_IN_CAP ? "quiz_first_pass" : "lesson_done";
      await award({ db, userId, reason, itemKey: `cap-${lesson}`, now: DAY_1 + lesson });
    }
    // Two tabs racing for the 21st place, a later lesson and a later quiz: none pays.
    await Promise.all([
      award({ db, userId, itemKey: "over-a", now: DAY_1 + 100 }),
      award({ db, userId, itemKey: "over-b", now: DAY_1 + 100 }),
    ]);
    await award({ db, userId, itemKey: "over-c", now: DAY_1 + 200 });
    await award({ db, userId, reason: "quiz_first_pass", itemKey: "quiz-over", now: DAY_1 + 300 });
    await award({ db, userId, reason: "course_done", itemKey: "course-1", now: DAY_1 + 400 });

    const day1 = await pointsOf({ db, userId });
    const capped = day1.events.filter((event) => event.reason !== "course_done" && event.reason !== "streak_day");
    expect(capped).toHaveLength(LESSON_AWARDS_PER_DAY);
    expect(capped.map((event) => event.itemKey)).not.toContain("quiz-over");
    const lessonPoints = (LESSON_AWARDS_PER_DAY - QUIZZES_IN_CAP) * 5 + QUIZZES_IN_CAP * 20;
    expect(day1.stats?.totalPoints).toBe(lessonPoints + 5 + 100);

    // The next day pays again, a quiz too. (A lesson past the cap is never paid later: it completed once, and
    // completion is what asks for the award; progress.service.test.ts checks that.)
    await award({ db, userId, itemKey: "next-day", now: DAY_1 + DAY_MS + 1 });
    await award({ db, userId, reason: "quiz_first_pass", itemKey: "next-day-quiz", now: DAY_1 + DAY_MS + 2 });
    const day2 = await pointsOf({ db, userId });
    expect(day2.events.slice(-3).map((event) => event.itemKey)).toEqual(expect.arrayContaining(["next-day", "next-day-quiz"]));
    expect(day2.stats).toMatchObject({ totalPoints: day1.stats!.totalPoints + 5 + 20 + 5, currentStreak: 2 });
  });

  it("an award with payStreak false moves no streak and pays no streak day or streak badge", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "no-streak" });
    await award({ db, userId, reason: "course_done", itemKey: "late-course", now: DAY_1, payStreak: false });
    const { events, stats, badges } = await pointsOf({ db, userId });
    expect(events).toEqual([{ reason: "course_done", itemKey: "late-course", points: 100 }]);
    expect(stats).toMatchObject({ totalPoints: 100, currentStreak: 0, longestStreak: 0, lastActiveDate: null });
    expect(badges.map((row) => row.badge)).toEqual(["first_course"]);
  });

  it("the verify replay pays each award its own value, in the verify week, with no streak; run twice pays once", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "replay" });
    const awards: ReplayAward[] = [
      { reason: "lesson_done", itemKey: "video-1", doneAt: DAY_1 - 3 * DAY_MS },
      { reason: "lesson_done", itemKey: "document-1", doneAt: DAY_1 - 2 * DAY_MS },
      { reason: "quiz_first_pass", itemKey: "quiz-1", doneAt: DAY_1 - DAY_MS },
    ];
    await replay({ db, userId, awards, now: DAY_1 });
    await replay({ db, userId, awards, now: DAY_1 + 1000 });
    await Promise.all([replay({ db, userId, awards, now: DAY_1 + 2000 }), replay({ db, userId, awards, now: DAY_1 + 2000 })]);

    const { events, weeks, stats, badges } = await pointsOf({ db, userId });
    expect(events.map((event) => [event.reason, event.itemKey, event.points]).sort()).toEqual([
      ["lesson_done", "document-1", 5],
      ["lesson_done", "video-1", 5],
      ["quiz_first_pass", "quiz-1", 20],
    ]);
    expect(weeks).toEqual([{ userId, weekStart: "2026-12-07", points: 30, reachedAt: DAY_1 }]);
    expect(stats).toMatchObject({ totalPoints: 30, currentStreak: 0, longestStreak: 0, lastActiveDate: null });
    expect(badges.map((row) => row.badge)).toEqual(["first_lesson"]);

    // The first learning action after verifying starts the streak at day one, as for any new learner.
    await award({ db, userId, itemKey: "after-verify", now: DAY_1 + 5000 });
    expect((await pointsOf({ db, userId })).stats).toMatchObject({ totalPoints: 40, currentStreak: 1 });
  });

  it(`the replay pays the first ${LESSON_AWARDS_PER_DAY} lessons of any kind by when they were done, and a later rerun pays no others`, async () => {
    const db = getDb();
    const userId = await newLearner({ id: "replay-cap" });
    const lessons: ReplayAward[] = Array.from({ length: LESSON_AWARDS_PER_DAY + 5 }, (_, index) => ({
      // Every third one is a quiz lesson: quizzes share the cap (M12 review).
      reason: index % 3 === 0 ? "quiz_first_pass" : "lesson_done",
      itemKey: `lesson-${String(index).padStart(2, "0")}`,
      // Done newest first in the list, so the order must come from doneAt.
      doneAt: DAY_1 - (index + 1) * 60_000,
    }));
    await replay({ db, userId, awards: lessons, now: DAY_1 });
    await replay({ db, userId, awards: lessons, now: DAY_1 + 2 * DAY_MS });

    const expected = lessons.slice(5);
    const paid = (await pointsOf({ db, userId })).events.map((event) => event.itemKey).sort();
    expect(paid).toEqual(expected.map((lesson) => lesson.itemKey).sort());
    const expectedPoints = expected.reduce((sum, lesson) => sum + (lesson.reason === "quiz_first_pass" ? 20 : 5), 0);
    // They fill the verify day's cap: a live lesson or quiz that day pays nothing.
    await award({ db, userId, itemKey: "live-same-day", now: DAY_1 + 1 });
    await award({ db, userId, reason: "quiz_first_pass", itemKey: "live-quiz-same-day", now: DAY_1 + 2 });
    expect((await pointsOf({ db, userId })).stats?.totalPoints).toBe(expectedPoints);
  });

  it("the replay pays an unverified learner nothing", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "replay-unverified", emailVerified: false });
    expect(pointReplaySteps({ db, actor: learner({ userId, emailVerified: false }), awards: [{ reason: "lesson_done", itemKey: "x", doneAt: DAY_1 }], now: DAY_1 })).toEqual([]);
    expect((await pointsOf({ db, userId })).events).toEqual([]);
  });

  it("the summary shows this week's points, and a streak of 0 once a day was missed", async () => {
    const db = getDb();
    const userId = await newLearner({ id: "summary" });
    expect(await getPointsSummary({ db, userId, now: DAY_1 })).toEqual({ totalPoints: 0, weekPoints: 0, currentStreak: 0, longestStreak: 0, badges: [] });

    // Friday and Saturday of one week, then Monday of the next.
    await award({ db, userId, itemKey: "fri", now: DAY_1 });
    await award({ db, userId, itemKey: "sat", now: DAY_1 + DAY_MS });
    expect(await getPointsSummary({ db, userId, now: DAY_1 + 2 * DAY_MS })).toMatchObject({
      totalPoints: 20,
      weekPoints: 20,
      currentStreak: 2,
      longestStreak: 2,
    });
    const monday = DAY_1 + 3 * DAY_MS;
    expect(await getPointsSummary({ db, userId, now: monday })).toMatchObject({ totalPoints: 20, weekPoints: 0, currentStreak: 0, longestStreak: 2 });
    expect((await getPointsSummary({ db, userId, now: monday })).badges).toEqual([{ badge: "first_lesson", awardedAt: DAY_1, weekStart: null }]);
  });

  it("the rebuild script gives back the live totals and streaks from the ledger", async () => {
    const db = getDb();
    const busy = await newLearner({ id: "rebuild-busy" });
    const quiet = await newLearner({ id: "rebuild-quiet" });
    const none = await newLearner({ id: "rebuild-none" });
    const days = [0, 1, 2, 4, 5, 9, 10, 11, 12];
    for (const day of days) {
      await award({ db, userId: busy, itemKey: `lesson-${day}`, now: DAY_1 + day * DAY_MS });
      if (day % 2 === 0) await award({ db, userId: busy, reason: "quiz_first_pass", itemKey: `quiz-${day}`, now: DAY_1 + day * DAY_MS + 60_000 });
    }
    await award({ db, userId: busy, reason: "course_done", itemKey: "course-1", now: DAY_1 + 12 * DAY_MS + 120_000 });
    await award({ db, userId: busy, itemKey: "straggler", now: DAY_1 + 3 * DAY_MS });
    await award({ db, userId: quiet, itemKey: "only-lesson", now: DAY_1 });
    const live = { busy: await pointsOf({ db, userId: busy }), quiet: await pointsOf({ db, userId: quiet }) };
    expect(live.busy.stats).toMatchObject({ currentStreak: 4, longestStreak: 4, lastActiveDate: "2026-12-23" });
    expect(live.busy.weeks.length).toBeGreaterThan(1);

    // Break the totals every way: wrong numbers, a lost week, a lost stats row, a stray week and a stray stats row
    // with no ledger rows behind them.
    await db.update(weeklyPoints).set({ points: 999, reachedAt: 1 }).where(eq(weeklyPoints.userId, busy));
    await db.delete(weeklyPoints).where(eq(weeklyPoints.weekStart, live.busy.weeks[0]!.weekStart));
    await db.update(learnerStats).set({ totalPoints: 0, currentStreak: 0, longestStreak: 50, lastActiveDate: null }).where(eq(learnerStats.userId, busy));
    await db.delete(learnerStats).where(eq(learnerStats.userId, quiet));
    await db.insert(weeklyPoints).values({ userId: quiet, weekStart: "2020-01-06", points: 40, reachedAt: 1 });
    await db.insert(learnerStats).values({ userId: none, totalPoints: 15, totalReachedAt: 1, updatedAt: 1 });

    await runRebuildScript(db);
    expect({ busy: await pointsOf({ db, userId: busy }), quiet: await pointsOf({ db, userId: quiet }) }).toEqual(live);
    expect((await pointsOf({ db, userId: none })).stats).toBeUndefined();
    // A second run changes nothing.
    await runRebuildScript(db);
    expect({ busy: await pointsOf({ db, userId: busy }), quiet: await pointsOf({ db, userId: quiet }) }).toEqual(live);
  });
}

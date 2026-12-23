// The leaderboard tests, written once and run on SQLite (leaderboard.service.test.ts) and on local D1
// (leaderboard.d1.test.ts): the board reads filter by a subquery of visible learners and order on the board index, and
// the Monday job's multi-row badge insert must behave the same on both drivers. Each test uses its own user ids and
// its own week, so one database can hold them all.
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { user } from "#server/db/schema/auth";
import { userBadges } from "#server/db/schema/points";
import { profiles } from "#server/db/schema/profiles";
import { awardWeeklyTopBadges, getAllTimeBoard, getWeeklyBoard } from "#server/features/leaderboard/leaderboard.service";
import { pointAwardSteps } from "#server/features/points";
import type { LearningReason } from "#server/features/points";
import { ensureProfile } from "#server/features/profiles";
import { insertTestUser } from "#server/testing/users";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
/** Wednesday 9 Dec 2026, 10:00 in Cambodia (week of Monday 7 Dec). */
const WEDNESDAY = Date.parse("2026-12-09T03:00:00Z");
const VISITOR: Actor = { kind: "visitor" };

interface ActorOfOptions {
  userId: string;
  emailVerified?: boolean;
  isAuthor?: boolean;
}

function actorOf(options: ActorOfOptions): Actor {
  const { userId, emailVerified = true, isAuthor = false } = options;
  return { kind: "user", userId, emailVerified, isAdmin: false, isAuthor };
}

export function defineLeaderboardTests(getDb: () => Db) {
  let counter = 0;

  /** A test's own week, so tests sharing one database never see each other's weekly rows. */
  function weekOf() {
    counter += 1;
    return WEDNESDAY + counter * 10 * WEEK_MS;
  }

  interface LearnerOptions {
    db: Db;
    nickname: string;
    emailVerified?: boolean;
  }

  async function learner(options: LearnerOptions) {
    const { db, nickname, emailVerified = true } = options;
    const userId = `board-${nickname}`;
    await insertTestUser({ db, id: userId, emailVerified });
    await ensureProfile({ db, userId, now: WEDNESDAY });
    await db.update(profiles).set({ nickname }).where(eq(profiles.userId, userId));
    return userId;
  }

  interface EarnOptions {
    db: Db;
    userId: string;
    itemKey: string;
    now: number;
    reason?: LearningReason;
  }

  async function earn(options: EarnOptions) {
    const { db, userId, itemKey, now, reason = "quiz_first_pass" } = options;
    await runBatch({ db, steps: pointAwardSteps({ db, actor: actorOf({ userId }), courseOwnerId: "course-owner", reason, itemKey, now }) });
  }

  interface HideOptions {
    db: Db;
    userId: string;
    hidden?: boolean;
  }

  async function hide(options: HideOptions) {
    const { db, userId, hidden = true } = options;
    await db.update(profiles).set({ hideFromLeaderboard: hidden }).where(eq(profiles.userId, userId));
  }

  it("orders by points, then by who reached the score first, on both boards; rows show no user id", async () => {
    const db = getDb();
    const week = weekOf();
    const early = await learner({ db, nickname: `Early${counter}` });
    const late = await learner({ db, nickname: `Late${counter}` });
    const top = await learner({ db, nickname: `Top${counter}` });
    // Early and Late both reach 25 (20 + a 5 streak day); Early first. Top has 50.
    await earn({ db, userId: early, itemKey: "q1", now: week });
    await earn({ db, userId: late, itemKey: "q1", now: week + 60_000 });
    await earn({ db, userId: top, itemKey: "q1", now: week + 120_000 });
    await earn({ db, userId: top, itemKey: "q2", now: week + 180_000 });

    const weekly = await getWeeklyBoard({ db, actor: actorOf({ userId: late }), now: week + DAY_MS });
    expect(weekly.entries.map((entry) => [entry.rank, entry.nickname, entry.points, entry.isMe])).toEqual([
      [1, `Top${counter}`, 45, false],
      [2, `Early${counter}`, 25, false],
      [3, `Late${counter}`, 25, true],
    ]);
    expect(weekly.me).toEqual({ emailVerified: true, hidden: false, points: 25, rank: 3 });
    expect(JSON.stringify(weekly)).not.toContain("board-");

    const allTime = await getAllTimeBoard({ db, actor: actorOf({ userId: early }) });
    const mine = allTime.entries.filter((entry) => entry.nickname.endsWith(String(counter)));
    expect(mine.map((entry) => entry.nickname)).toEqual([`Top${counter}`, `Early${counter}`, `Late${counter}`]);
    expect(allTime.me).toMatchObject({ points: 25, rank: mine[1]!.rank });
  });

  it("hiding removes a learner from both boards and last week's top 3 at once; their points still count", async () => {
    const db = getDb();
    const week = weekOf();
    const first = await learner({ db, nickname: `Shy${counter}` });
    const second = await learner({ db, nickname: `Open${counter}` });
    await earn({ db, userId: first, itemKey: "q1", now: week - WEEK_MS });
    await earn({ db, userId: first, itemKey: "q2", now: week });
    await earn({ db, userId: first, itemKey: "q3", now: week + 1 });
    await earn({ db, userId: second, itemKey: "q1", now: week + 2 });

    const before = await getWeeklyBoard({ db, actor: actorOf({ userId: second }), now: week + DAY_MS });
    expect(before.entries.map((entry) => entry.nickname)).toEqual([`Shy${counter}`, `Open${counter}`]);
    expect(before.lastWeek.entries.map((entry) => entry.nickname)).toEqual([`Shy${counter}`]);
    expect(before.me?.rank).toBe(2);

    await hide({ db, userId: first });
    const after = await getWeeklyBoard({ db, actor: actorOf({ userId: first }), now: week + DAY_MS });
    expect(after.entries.map((entry) => [entry.rank, entry.nickname])).toEqual([[1, `Open${counter}`]]);
    expect(after.lastWeek.entries).toEqual([]);
    expect(after.me).toEqual({ emailVerified: true, hidden: true, points: 45, rank: null });
    expect((await getWeeklyBoard({ db, actor: actorOf({ userId: second }), now: week + DAY_MS })).me?.rank).toBe(1);
    expect((await getAllTimeBoard({ db, actor: VISITOR })).entries.map((entry) => entry.nickname)).not.toContain(`Shy${counter}`);

    await hide({ db, userId: first, hidden: false });
    expect((await getWeeklyBoard({ db, actor: VISITOR, now: week + DAY_MS })).entries.map((entry) => entry.nickname)).toEqual([`Shy${counter}`, `Open${counter}`]);
  });

  it("leaves a suspended learner out of both boards until the suspension is lifted; their points stay (M28)", async () => {
    const db = getDb();
    const week = weekOf();
    const gone = await learner({ db, nickname: `Gone${counter}` });
    const stays = await learner({ db, nickname: `Stays${counter}` });
    await earn({ db, userId: gone, itemKey: "q1", now: week });
    await earn({ db, userId: stays, itemKey: "q1", now: week + 1 });
    const boards = async () => {
      const [weekly, allTime] = await Promise.all([getWeeklyBoard({ db, actor: VISITOR, now: week + DAY_MS }), getAllTimeBoard({ db, actor: VISITOR })]);
      return [weekly, allTime].map((board) => board.entries.map((entry) => entry.nickname).filter((name) => [`Gone${counter}`, `Stays${counter}`].includes(name)));
    };
    const both = [`Gone${counter}`, `Stays${counter}`];
    expect(await boards()).toEqual([both, both]);
    await db.update(user).set({ suspendedAt: new Date(week), suspendedReason: "Spam", suspendedBy: "admin" }).where(eq(user.id, gone));
    expect(await boards()).toEqual([[`Stays${counter}`], [`Stays${counter}`]]);
    expect((await getWeeklyBoard({ db, actor: actorOf({ userId: stays }), now: week + DAY_MS })).me?.rank).toBe(1);
    await db.update(user).set({ suspendedAt: null, suspendedReason: null, suspendedBy: null }).where(eq(user.id, gone));
    expect(await boards()).toEqual([both, both]);
  });

  it("shows the top 50 and the caller's rank below them; a visitor has no place, and an author ranks like anyone (M27)", async () => {
    const db = getDb();
    const week = weekOf();
    const ids: string[] = [];
    for (let index = 0; index < 51; index += 1) {
      const userId = await learner({ db, nickname: `Many${counter}x${index}` });
      ids.push(userId);
      // Earlier learners earn more, so the order is the index order.
      await earn({
        db,
        userId,
        itemKey: "q",
        now: week + index * 1000,
        reason: index < 25 ? "course_done" : "quiz_first_pass",
      });
      if (index < 10) await earn({ db, userId, itemKey: "q-extra", now: week + index * 1000 + 1 });
    }
    const last = await learner({ db, nickname: `Last${counter}` });
    await earn({ db, userId: last, itemKey: "doc", now: week + 100_000, reason: "lesson_done" });

    const board = await getWeeklyBoard({ db, actor: actorOf({ userId: last }), now: week + DAY_MS });
    expect(board.entries).toHaveLength(50);
    expect(board.entries.at(-1)?.nickname).toBe(`Many${counter}x49`);
    expect(board.me).toEqual({ emailVerified: true, hidden: false, points: 10, rank: 52 });
    expect((await getWeeklyBoard({ db, actor: VISITOR, now: week + DAY_MS })).me).toBeNull();
    expect((await getWeeklyBoard({ db, actor: actorOf({ userId: last, emailVerified: true, isAuthor: true }), now: week + DAY_MS })).me).toEqual(board.me);
    // 52 learners: slow on local D1.
  }, 30_000);

  it("an unverified learner has no points and no rank yet; a learner with no profile row is not shown", async () => {
    const db = getDb();
    const week = weekOf();
    const unverified = await learner({ db, nickname: `New${counter}`, emailVerified: false });
    expect((await getWeeklyBoard({ db, actor: actorOf({ userId: unverified, emailVerified: false }), now: week })).me).toEqual({ emailVerified: false, hidden: false, points: 0, rank: null });

    const noProfile = `board-noprofile-${counter}`;
    await insertTestUser({ db, id: noProfile, emailVerified: true });
    await earn({ db, userId: noProfile, itemKey: "q", now: week });
    const board = await getWeeklyBoard({ db, actor: actorOf({ userId: noProfile }), now: week + 1 });
    expect(board.entries).toEqual([]);
    expect(board.me).toEqual({ emailVerified: true, hidden: false, points: 25, rank: null });
  });

  it("the week resets on Monday 00:00 Cambodia time: last week's points move to last week's top 3", async () => {
    const db = getDb();
    const week = weekOf();
    const userId = await learner({ db, nickname: `Reset${counter}` });
    const board = await getWeeklyBoard({ db, actor: VISITOR, now: week });
    await earn({ db, userId, itemKey: "q", now: week });
    // The Sunday 23:59:59 and Monday 00:00 of the week after `week`, in Cambodia (UTC+7).
    const nextMonday = Date.parse(`${board.weekStart}T17:00:00Z`) + 6 * DAY_MS;
    const sundayView = await getWeeklyBoard({ db, actor: VISITOR, now: nextMonday - 1000 });
    expect(sundayView.entries.map((entry) => entry.nickname)).toEqual([`Reset${counter}`]);
    const mondayView = await getWeeklyBoard({ db, actor: VISITOR, now: nextMonday });
    expect(mondayView.weekStart).not.toBe(board.weekStart);
    expect(mondayView.entries).toEqual([]);
    expect(mondayView.lastWeek).toEqual({ weekStart: board.weekStart, entries: [{ rank: 1, nickname: `Reset${counter}`, avatarId: "owl", points: 25, isMe: false }] });
  });

  it("the Monday job gives last week's visible top 10 their badge; run twice gives the same badges", async () => {
    const db = getDb();
    const week = weekOf();
    const ids: string[] = [];
    for (let index = 0; index < 12; index += 1) {
      const userId = await learner({ db, nickname: `Job${counter}x${index}` });
      ids.push(userId);
      await earn({ db, userId, itemKey: "q", now: week + index * 1000 });
    }
    await hide({ db, userId: ids[0]! });
    const monday = week + WEEK_MS;
    const lastWeek = (await getWeeklyBoard({ db, actor: VISITOR, now: week })).weekStart;

    expect(await awardWeeklyTopBadges({ db, now: monday })).toEqual({ weekStart: lastWeek, topCount: 10 });
    const badgesOf = async () => {
      const rows = await db.select({ userId: userBadges.userId, weekStart: userBadges.weekStart }).from(userBadges).where(eq(userBadges.badge, "weekly_top_10")).all();
      return rows.filter((row) => ids.includes(row.userId)).sort((a, b) => a.userId.localeCompare(b.userId));
    };
    const first = await badgesOf();
    // Places 2 to 11 (the hidden learner was first): the 12th misses out.
    expect(first.map((row) => row.userId).sort()).toEqual(ids.slice(1, 11).sort());
    expect(first.every((row) => row.weekStart === lastWeek)).toBe(true);

    await awardWeeklyTopBadges({ db, now: monday + 60_000 });
    expect(await badgesOf()).toEqual(first);

    // A later week's top 10 keeps the week the badge was first earned (decision 0007).
    await earn({ db, userId: ids[1]!, itemKey: "q-later", now: monday });
    await awardWeeklyTopBadges({ db, now: monday + WEEK_MS });
    const kept = await db.select().from(userBadges).where(and(eq(userBadges.userId, ids[1]!), eq(userBadges.badge, "weekly_top_10"))).get();
    expect(kept?.weekStart).toBe(lastWeek);
  });
}

import type { AllTimeBoardView, BoardMe, WeeklyBoardView } from "#shared/contracts/leaderboard";
import { BOARD_SIZE, LAST_WEEK_TOP } from "#shared/points";
import type { Actor } from "#server/auth/actor";
import { boardWeeks, findBoardPlace, listBoardTop, weeklyTopBadgeSteps } from "#server/features/points";
import type { Board } from "#server/features/points";
import { getBoardProfiles, visibleLearnerIds } from "#server/features/profiles";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { toBoardEntries } from "./leaderboard.mappers";

// The leaderboards (plan M12; data-model.md "Board queries"). This feature owns no table: the points feature reads the
// totals in board order and the profiles feature says who may appear (not hidden) and gives nicknames and avatars.
// Only verified learners are ever paid and the author never is, so only they have rows. Ties: more points first, then
// who reached the score first (agreed), then the user id so the order never changes between reads.

/** The weekly_top_10 badge goes to last week's top this many. */
export const WEEKLY_BADGE_TOP = 10;

interface BoardReadOptions {
  db: Db;
  actor: Actor;
  board: Board;
  limit: number;
}

/** A board's top rows as entries, read with the visible set as it is now. */
async function readEntries(options: BoardReadOptions) {
  const { db, actor, board, limit } = options;
  const visibleUserIds = visibleLearnerIds({ db });
  const rows = await listBoardTop({ db, board, visibleUserIds, limit });
  const profiles = await getBoardProfiles({ db, userIds: rows.map((row) => row.userId) });
  return toBoardEntries({ rows, profiles, meId: actor.kind === "user" ? actor.userId : null });
}

/** The caller's place on a board, or null for a visitor and the author. A hidden learner has points but no rank. */
async function readMe(options: { db: Db; actor: Actor; board: Board }): Promise<BoardMe> {
  const { db, actor, board } = options;
  if (actor.kind !== "user" || actor.isAuthor) return null;
  const { userId } = actor;
  const [profiles, place] = await Promise.all([
    getBoardProfiles({ db, userIds: [userId] }),
    findBoardPlace({ db, board, visibleUserIds: visibleLearnerIds({ db }), userId }),
  ]);
  // No profile yet (made on the next profile read) counts as not shown, like the board query.
  const hidden = profiles.get(userId)?.hidden ?? false;
  const shown = profiles.has(userId) && !hidden;
  return { emailVerified: actor.emailVerified, hidden, points: place?.points ?? 0, rank: shown ? (place?.rank ?? null) : null };
}

/** The weekly board: this Cambodia week's top 50, the caller's place, and last week's top 3. */
export async function getWeeklyBoard(options: { db: Db; actor: Actor; now: number }): Promise<WeeklyBoardView> {
  const { db, actor, now } = options;
  const { thisWeek, lastWeek } = boardWeeks(now);
  const thisBoard: Board = { kind: "weekly", weekStart: thisWeek };
  const [entries, me, lastWeekEntries] = await Promise.all([
    readEntries({ db, actor, board: thisBoard, limit: BOARD_SIZE }),
    readMe({ db, actor, board: thisBoard }),
    readEntries({ db, actor, board: { kind: "weekly", weekStart: lastWeek }, limit: LAST_WEEK_TOP }),
  ]);
  return { weekStart: thisWeek, entries, me, lastWeek: { weekStart: lastWeek, entries: lastWeekEntries } };
}

/** The all-time board: the top 50 by total points, and the caller's place. */
export async function getAllTimeBoard(options: { db: Db; actor: Actor }): Promise<AllTimeBoardView> {
  const { db, actor } = options;
  const board: Board = { kind: "allTime" };
  const [entries, me] = await Promise.all([
    readEntries({ db, actor, board, limit: BOARD_SIZE }),
    readMe({ db, actor, board }),
  ]);
  return { entries, me };
}

/**
 * The Monday job (Sunday 17:00 UTC, Monday 00:00 in Cambodia): weekly_top_10 for last week's visible top 10. Learners
 * hidden at that moment get none (data-model.md "Defaults I picked"). Safe to run twice: the badge's primary key gives
 * it once per learner, ever, keeping the first week (decision 0007); runJob also skips a week key already done.
 */
export async function awardWeeklyTopBadges(options: { db: Db; now: number }) {
  const { db, now } = options;
  const { lastWeek } = boardWeeks(now);
  const rows = await listBoardTop({
    db,
    board: { kind: "weekly", weekStart: lastWeek },
    visibleUserIds: visibleLearnerIds({ db }),
    limit: WEEKLY_BADGE_TOP,
  });
  const userIds = rows.map((row) => row.userId);
  if (userIds.length > 0) await runBatch({ db, steps: weeklyTopBadgeSteps({ db, userIds, weekStart: lastWeek, now }) });
  return { weekStart: lastWeek, topCount: userIds.length };
}

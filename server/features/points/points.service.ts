import type { Actor } from "#server/auth/actor";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import {
  addEventToStatsStatement,
  addEventToWeeklyStatement,
  insertLedgerBadgeStatement,
  insertPointEventStatement,
  insertStreakBadgeStatement,
  insertStreakDayStatement,
  updateStreakStatement,
} from "./points.repository";
import { awardDates, COURSES_FOR_BADGE, POINT_VALUES, STREAK_BADGES } from "./points.rules";
import type { LearningReason } from "./points.rules";

export interface PointAwardOptions {
  db: Db;
  /** The session's actor. The user id and the verified flag both come from it, never from the client. */
  actor: Actor;
  reason: LearningReason;
  /** Lesson id for lesson_done and quiz_first_pass, course id for course_done. */
  itemKey: string;
  now: number;
}

/**
 * The statements that pay one learning action, for the caller's own batch (the one that records the action),
 * so the action and its points commit together or not at all.
 *
 * Learners without a verified email are paid nothing and nothing is written: no ledger row, totals, streak or
 * badge (spec.md "Accounts and profile"; open-questions answer, Dec 11). Their earlier actions are paid when they
 * verify (M12), with no streak back-pay.
 *
 * The author account is paid nothing either: everything the author does in the lesson player is a preview, which
 * must never earn points, a streak, a badge or a leaderboard place (M7 review; owner's decision, Dec 11, M8).
 *
 * Safe to run twice: a repeat of the same (learner, reason, item) hits the ledger key, and every later statement
 * is guarded by that ledger row's id, so totals, streak and streak day move once.
 */
export function pointAwardSteps(options: PointAwardOptions): BatchStep[] {
  const { db, actor, reason, itemKey, now } = options;
  if (actor.kind !== "user" || !actor.emailVerified || actor.isAuthor) return [];
  const { userId } = actor;
  const { today, yesterday, weekStart } = awardDates(now);
  const actionEventId = newId();
  const streakEventId = newId();

  const statements = [
    insertPointEventStatement({
      db,
      id: actionEventId,
      userId,
      reason,
      itemKey,
      points: POINT_VALUES[reason],
      localDate: today,
      weekStart,
      now,
    }),
    addEventToWeeklyStatement({ db, eventId: actionEventId }),
    addEventToStatsStatement({ db, eventId: actionEventId }),
    updateStreakStatement({ db, userId, eventId: actionEventId, today, yesterday }),
    insertStreakDayStatement({
      db,
      id: streakEventId,
      userId,
      points: POINT_VALUES.streak_day,
      today,
      weekStart,
      now,
    }),
    addEventToWeeklyStatement({ db, eventId: streakEventId }),
    addEventToStatsStatement({ db, eventId: streakEventId }),
    // Badges carry their own condition, so each statement is a no-op until it holds and after it was given.
    insertLedgerBadgeStatement({
      db,
      userId,
      badge: "first_lesson",
      reasons: ["lesson_done", "quiz_first_pass"],
      atLeast: 1,
      now,
    }),
    insertLedgerBadgeStatement({ db, userId, badge: "first_course", reasons: ["course_done"], atLeast: 1, now }),
    insertLedgerBadgeStatement({
      db,
      userId,
      badge: "courses_5",
      reasons: ["course_done"],
      atLeast: COURSES_FOR_BADGE,
      now,
    }),
    ...STREAK_BADGES.map(({ badge, days }) => insertStreakBadgeStatement({ db, userId, badge, days, now })),
  ];
  return statements.map((statement) => ({ statement }));
}

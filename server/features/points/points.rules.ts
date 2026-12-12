import { cambodiaLocalDate, cambodiaWeekStart } from "#server/utils/time";

// Pure rules for one award. Point values are agreed in spec.md "Points, streaks and badges" and live in code.

/** The learning actions that pay points. Each one is also a streak action (data-model.md "Defaults I picked"). */
export type LearningReason = "lesson_done" | "quiz_first_pass" | "course_done";

export const POINT_VALUES = {
  lesson_done: 5,
  quiz_first_pass: 20,
  course_done: 100,
  streak_day: 5,
} as const;

/** Badges from a streak length, and the length each needs. */
export const STREAK_BADGES = [
  { badge: "streak_7", days: 7 },
  { badge: "streak_30", days: 30 },
] as const;

/** courses_5 needs this many finished courses. */
export const COURSES_FOR_BADGE = 5;

/**
 * At most this many lessons of any kind are paid per learner per Cambodia day (owner's decisions, Dec 12, 2026, M12:
 * decision 0033, extended to quiz lessons at the M12 review). Video lessons each keep their own heartbeat clock,
 * document lessons complete on a click, and a quiz shows which answers were right with unlimited tries, so without a
 * cap one script could collect every lesson's points in the catalog within an hour. Lessons past the cap still count as
 * done, pay nothing and are never paid later. The verify replay counts toward the cap too, or studying unverified would
 * skip it. Finished courses are not capped.
 */
export const LESSON_AWARDS_PER_DAY = 20;

/** The awards that count toward LESSON_AWARDS_PER_DAY: finishing a lesson (a quiz lesson pays quiz_first_pass). */
export const DAILY_CAPPED_REASONS = ["lesson_done", "quiz_first_pass"] as const satisfies readonly LearningReason[];

/** True for an award that counts toward the daily lesson cap. */
export function isDailyCapped(reason: LearningReason) {
  return (DAILY_CAPPED_REASONS as readonly LearningReason[]).includes(reason);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** The Cambodia day, the day before, and the Cambodia week of an award made at `now`. */
export function awardDates(now: number) {
  return {
    today: cambodiaLocalDate(now),
    yesterday: cambodiaLocalDate(now - DAY_MS),
    weekStart: cambodiaWeekStart(now),
  };
}

/** The Cambodia week of `now` and the one before it, for the boards and the Monday job. */
export function boardWeeks(now: number) {
  return { thisWeek: cambodiaWeekStart(now), lastWeek: cambodiaWeekStart(now - WEEK_MS) };
}

/** How long ago the current Cambodia week began (Monday 00:00 Cambodia time, Sunday 17:00 UTC). */
export function msSinceWeekStart(now: number) {
  return now - Date.parse(`${cambodiaWeekStart(now)}T00:00:00+07:00`);
}

/**
 * The streak to show today (data-model.md: derived on read, no midnight job): the stored streak while its last day is
 * today or yesterday, else 0, because a missed day has already broken it.
 */
export function shownStreak(options: { currentStreak: number; lastActiveDate: string | null; now: number }) {
  const { currentStreak, lastActiveDate, now } = options;
  const { today, yesterday } = awardDates(now);
  return lastActiveDate === today || lastActiveDate === yesterday ? currentStreak : 0;
}

export interface ReplayAward {
  reason: LearningReason;
  itemKey: string;
  /** When the learner did it (lesson completed_at), to pay the earliest lessons first. */
  doneAt: number;
}

/**
 * The awards a verify replay pays, in a fixed order: every finished course, and the learner's first
 * LESSON_AWARDS_PER_DAY lessons of any kind (video, document or quiz) by when they were done (ties by lesson id). The
 * set doesn't depend on what was paid before, so a second run (even on a later day) pays nothing new.
 */
export function replayAwards(awards: readonly ReplayAward[]): ReplayAward[] {
  const lessons = awards
    .filter((award) => isDailyCapped(award.reason))
    .toSorted((a, b) => a.doneAt - b.doneAt || (a.itemKey < b.itemKey ? -1 : a.itemKey > b.itemKey ? 1 : 0))
    .slice(0, LESSON_AWARDS_PER_DAY);
  return [...awards.filter((award) => !isDailyCapped(award.reason)), ...lessons];
}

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

const DAY_MS = 24 * 60 * 60 * 1000;

/** The Cambodia day, the day before, and the Cambodia week of an award made at `now`. */
export function awardDates(now: number) {
  return {
    today: cambodiaLocalDate(now),
    yesterday: cambodiaLocalDate(now - DAY_MS),
    weekStart: cambodiaWeekStart(now),
  };
}

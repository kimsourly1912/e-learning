// Points and badges shared by the server and the app (spec "Points, streaks and badges").

/** The agreed starting badges (spec, Dec 11). The user_badges table checks the same list. */
export const BADGE_IDS = ["first_lesson", "first_course", "streak_7", "streak_30", "courses_5", "weekly_top_10"] as const;

export type BadgeId = (typeof BADGE_IDS)[number];

/** How many learners a board shows, and how many of last week's winners the weekly board repeats (spec "Leaderboard"). */
export const BOARD_SIZE = 50;
export const LAST_WEEK_TOP = 3;

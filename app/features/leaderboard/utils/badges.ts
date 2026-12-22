import type { BadgeId } from "#shared/points";

// How each badge looks on My learning. Typed as a Record over the shared ids, so a new badge id is a type error here
// until it has a name and an icon. The icons are listed in nuxt.config.ts (names picked at run time).

export const BADGE_INFO: Record<BadgeId, { label: string; description: string; icon: string }> = {
  first_lesson: { label: "First lesson", description: "Finished your first lesson", icon: "i-lucide-book-open" },
  first_course: { label: "First course", description: "Passed your first final exam", icon: "i-lucide-graduation-cap" },
  streak_7: { label: "7-day streak", description: "Learned 7 days in a row", icon: "i-lucide-flame" },
  streak_30: { label: "30-day streak", description: "Learned 30 days in a row", icon: "i-lucide-flame" },
  courses_5: { label: "5 courses", description: "Finished 5 courses", icon: "i-lucide-award" },
  weekly_top_10: { label: "Weekly top 10", description: "Finished a week in the top 10", icon: "i-lucide-trophy" },
};

const WEEK = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

/** "2026-12-07" (a Monday in Cambodia) as "7 Dec 2026". Read as a plain date, so no time zone can move it. */
export function formatWeekStart(weekStart: string) {
  const [year, month, day] = weekStart.split("-").map(Number);
  return WEEK.format(new Date(Date.UTC(year!, month! - 1, day)));
}

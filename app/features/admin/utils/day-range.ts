import { startOfMonth } from "@internationalized/date";
import type { CalendarDate } from "@internationalized/date";

export interface DayRangePreset {
  label: string;
  from?: string;
  to?: string;
}

/** The quick choices of a date filter, each ending today at the latest. */
export function dayRangePresets(today: CalendarDate): DayRangePreset[] {
  const until = (first: CalendarDate, last = today) => ({ from: first.toString(), to: last.toString() });
  const yesterday = today.subtract({ days: 1 });
  return [
    { label: "Any date" },
    { label: "Today", ...until(today) },
    { label: "Yesterday", ...until(yesterday, yesterday) },
    { label: "Last 7 days", ...until(today.subtract({ days: 6 })) },
    { label: "Last 30 days", ...until(today.subtract({ days: 29 })) },
    { label: "This month", ...until(startOfMonth(today)) },
  ];
}

// Dates like 2026-12-23 name a day, not a moment, so they print in UTC whatever the browser's time zone is.
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const SHORT_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const print = (day: string) => DAY.format(time(day));

/** "1 Dec – 5 Dec 2026" (both years when they differ), one day alone, or an open side. */
export function formatDayRange(options: { from?: string; to?: string }) {
  const { from, to } = options;
  if (from && to) {
    if (from === to) return print(from);
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return `${sameYear ? SHORT_DAY.format(time(from)) : print(from)} – ${print(to)}`;
  }
  if (from) return `From ${print(from)}`;
  if (to) return `Until ${print(to)}`;
  return "Any date";
}

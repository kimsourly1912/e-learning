// How dates about authors and applications print: Cambodia time, like the rest of the app ("12 January 2027").

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "numeric", month: "long", year: "numeric" });

export function formatDay(at: number) {
  return DAY.format(new Date(at));
}

const DAY_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Phnom_Penh",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "23 Dec 2026, 14:05", for the audit log. */
export function formatDayTime(at: number) {
  return DAY_TIME.format(new Date(at));
}

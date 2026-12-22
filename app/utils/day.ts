// How dates about authors and applications print: Cambodia time, like the rest of the app ("12 January 2027").

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "numeric", month: "long", year: "numeric" });

export function formatDay(at: number) {
  return DAY.format(new Date(at));
}

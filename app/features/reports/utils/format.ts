// How the review queue prints a report date: Cambodia time, like the rest of the app ("12 Dec 2026").

const REPORTED_ON = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "numeric", month: "short", year: "numeric" });

export function formatReportedOn(reportedAt: number) {
  return REPORTED_ON.format(new Date(reportedAt));
}

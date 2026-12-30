// How every date and time in the app prints: "30 Dec 2026" and "30 Dec 2026, 2:38 PM", in Cambodia time whatever the
// reader's browser is set to. A certificate's issue date alone has a long month, like its PDF (formatIssuedOn).

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Phnom_Penh", day: "numeric", month: "short", year: "numeric" });

/** "30 Dec 2026" */
export function formatDay(at: number) {
  return DAY.format(new Date(at));
}

const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Phnom_Penh", hour: "numeric", minute: "2-digit", hourCycle: "h12" });

const TIME_SECONDS = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Phnom_Penh", hour: "numeric", minute: "2-digit", second: "2-digit", hourCycle: "h12" });

/** Browsers put different spaces before AM and PM; this makes them one. */
const oneSpace = (time: string) => time.replace(/\s/g, " ");

/** "30 Dec 2026, 2:38 PM" */
export function formatDayTime(at: number) {
  return `${formatDay(at)}, ${oneSpace(TIME.format(new Date(at)))}`;
}

/** "2:38:05 PM", for audit entries grouped under their date. */
export function formatTimeSeconds(at: number) {
  return oneSpace(TIME_SECONDS.format(new Date(at)));
}

/** "30 Dec 2026, 2:38:05 PM", for the audit log only. */
export function formatDayTimeSeconds(at: number) {
  return `${formatDay(at)}, ${formatTimeSeconds(at)}`;
}

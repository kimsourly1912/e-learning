// Cambodia time is UTC+7 all year (no daylight saving). Every day and week rule goes through this file.
// Instants are stored as UTC milliseconds; Cambodia dates are "YYYY-MM-DD" text.

const CAMBODIA_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The Cambodia calendar date of an instant, as "YYYY-MM-DD". */
export function cambodiaLocalDate(instantMs: number) {
  return new Date(instantMs + CAMBODIA_OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant a Cambodia calendar date ("YYYY-MM-DD") starts: 17:00 UTC the day before. */
export function cambodiaDayStart(localDate: string) {
  return Date.parse(`${localDate}T00:00:00Z`) - CAMBODIA_OFFSET_MS;
}

/** The instant a Cambodia calendar date ends, which is the start of the next one. */
export function cambodiaDayEnd(localDate: string) {
  return cambodiaDayStart(localDate) + DAY_MS;
}

const LONG_DATE = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

/** The Cambodia calendar date of an instant in words, for emails: "January 5, 2027". */
export function cambodiaLongDate(instantMs: number) {
  return LONG_DATE.format(new Date(instantMs + CAMBODIA_OFFSET_MS));
}

/**
 * The Monday that starts the Cambodia week holding this instant, as "YYYY-MM-DD".
 * A week runs Monday 00:00 to Sunday 24:00 Cambodia time, so it turns at Sunday 17:00 UTC.
 */
export function cambodiaWeekStart(instantMs: number) {
  const local = new Date(instantMs + CAMBODIA_OFFSET_MS);
  // getUTCDay on the shifted date gives the Cambodia weekday: 0 = Sunday ... 6 = Saturday.
  const daysSinceMonday = (local.getUTCDay() + 6) % 7;
  return new Date(local.getTime() - daysSinceMonday * DAY_MS).toISOString().slice(0, 10);
}

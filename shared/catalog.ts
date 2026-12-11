import * as v from "valibot";

// Public catalog values both sides need. The server decides every rule; the search box uses these for early
// messages only.

/**
 * Title search is at most 40 characters (plan M6). Counted in UTF-16 units, like the browser's maxlength, so the
 * box and the server agree. Spaces at the ends are trimmed first; an empty search means no search.
 */
export const CATALOG_SEARCH_MAX = 40;
export const catalogSearchSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(CATALOG_SEARCH_MAX, `Search with at most ${CATALOG_SEARCH_MAX} characters`),
);

/** A course's estimated time for cards and the course page: "45 min", "2 h", "2 h 15 min". Rounded up to a minute. */
export function formatEstimatedTime(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

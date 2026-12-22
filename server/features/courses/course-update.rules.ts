// Pure rules for reviewing and publishing a course's private update (M23, decision 0059): what changed between the
// live rows and the update's, by id (an update reuses the live ids).

export interface ComparedRows<T extends { id: string }> {
  /** The live rows that are not removed. */
  live: T[];
  update: T[];
  /** The fields compared, by column key. */
  fields: readonly string[];
}

export interface RowChanges<T> {
  /** Update rows with no live row, in update order. */
  added: T[];
  /** Rows in both whose fields differ, with the names of those fields (the update's row). */
  changed: { row: T; fields: string[] }[];
  /** Live rows the update lacks, in live order. */
  removed: T[];
}

/** Added, changed (field names) and removed rows. Values are compared as stored (null equals null). */
export function compareRows<T extends { id: string }>(options: ComparedRows<T>): RowChanges<T> {
  const { live, update, fields } = options;
  const liveById = new Map(live.map((row) => [row.id, row]));
  const updateIds = new Set(update.map((row) => row.id));
  const added: T[] = [];
  const changed: { row: T; fields: string[] }[] = [];
  for (const row of update) {
    const before = liveById.get(row.id);
    if (!before) {
      added.push(row);
      continue;
    }
    const [was, now] = [before as Record<string, unknown>, row as Record<string, unknown>];
    const differing = fields.filter((field) => was[field] !== now[field]);
    if (differing.length > 0) changed.push({ row, fields: differing });
  }
  return { added, changed, removed: live.filter((row) => !updateIds.has(row.id)) };
}

interface ChangesContentOptions {
  changedFields: string[];
  contentFields: readonly string[];
}

/**
 * Whether a changed row's version moves on at publish: only a change to a content field does, not a move or a reorder
 * (the same split as applyUpdateContentStatements in SQL).
 */
export function changesContent(options: ChangesContentOptions) {
  const { changedFields, contentFields } = options;
  return changedFields.some((field) => contentFields.includes(field));
}

/** The course details an update can change, by field name. */
export const COURSE_DETAIL_FIELDS = ["title", "summary", "description", "coverKey", "categoryId", "examEnabled", "examQuestionsPerTry"] as const;

type CourseDetails = Record<(typeof COURSE_DETAIL_FIELDS)[number], unknown>;

export function changedCourseFields(options: { live: CourseDetails; update: CourseDetails }) {
  const { live, update } = options;
  return COURSE_DETAIL_FIELDS.filter((field) => live[field] !== update[field]);
}

export interface EditedOnSiteOptions {
  status: "draft" | "published" | "unpublished";
  version: number;
  /** The version right after the last course file was saved there; null when none ever was (decision 0072). */
  fileVersion: number | null;
  /** The course's open update, with its own two numbers. */
  update: { version: number; fileVersion: number | null } | null;
}

/**
 * Whether a person changed the draft or the open update since the last course file was saved there (decision 0073). Null
 * for a course that has left draft and has no open update: publishing moves its version without file_version, so the
 * numbers say nothing, and a replace there only starts an update its author reviews.
 */
export function editedOnSite(options: EditedOnSiteOptions): boolean | null {
  const { status, version, fileVersion, update } = options;
  if (update) return update.fileVersion !== update.version;
  return status === "draft" ? fileVersion !== version : null;
}

/** Keys in `before` that no key in `after` keeps: the files a change leaves unused. */
export function unusedKeys(options: { before: (string | null)[]; after: (string | null)[] }) {
  const { before, after } = options;
  const kept = new Set(after);
  return [...new Set(before.filter((key): key is string => key !== null && !kept.has(key)))];
}

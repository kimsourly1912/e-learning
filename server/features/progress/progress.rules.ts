// Pure rules for lesson progress (plan M8). Tested without a database.

/**
 * A heartbeat may credit at most this many seconds of video per second of real time since the last accepted beat,
 * so a learner watching at 2x completes, and a faker still needs about 45% of the video's length in real time
 * (owner's decision, Dec 11, M8).
 */
export const MAX_PLAYBACK_RATE = 2;

/** Seconds added to every beat's allowance, for clock and network jitter. The first beat of a lesson gets only this. */
export const BEAT_MARGIN_SECONDS = 5;

/** A video lesson is done at 90% of its stored length (spec "Video lessons"). */
export function isVideoDone(options: { positionSeconds: number; durationSeconds: number }) {
  const { positionSeconds, durationSeconds } = options;
  return positionSeconds * 10 >= durationSeconds * 9;
}

export interface CreditBeatOptions {
  /** Highest position credited so far (0 for a new row). */
  storedPositionSeconds: number;
  /** Time of the last accepted beat, null before the first. */
  lastBeatAt: number | null;
  /** Time of the lesson's first accepted beat (when its progress row was made), null before the first. */
  firstBeatAt: number | null;
  /** The position the browser says the player is at. Never trusted beyond the allowance. */
  reportedPositionSeconds: number;
  durationSeconds: number;
  now: number;
}

/** Seconds of video that `elapsedMs` of real time may credit: MAX_PLAYBACK_RATE times it, plus the margin. */
function allowanceSeconds(elapsedMs: number) {
  return Math.floor((Math.max(0, elapsedMs) / 1000) * MAX_PLAYBACK_RATE) + BEAT_MARGIN_SECONDS;
}

/**
 * The position a heartbeat may save: the reported one, but at most the stored position plus the real time since the
 * last beat (times MAX_PLAYBACK_RATE) plus a margin, and never past the video's length. It only moves forward, so
 * seeking back or a second tab never lowers it, and two tabs share one clock (last_beat_at), so they never add up.
 *
 * The margin is added once per lesson, not once per beat: the position is also capped at MAX_PLAYBACK_RATE times the
 * real time since the lesson's first beat plus one margin. Without that cap, beats sent every fraction of a second
 * would each add the margin and complete a 10-minute video in about 20 seconds (M8 review).
 */
export function creditBeat(options: CreditBeatOptions) {
  const { storedPositionSeconds, lastBeatAt, firstBeatAt, reportedPositionSeconds, durationSeconds, now } = options;
  const sinceLastBeat = storedPositionSeconds + allowanceSeconds(lastBeatAt === null ? 0 : now - lastBeatAt);
  const sinceFirstBeat = allowanceSeconds(firstBeatAt === null ? 0 : now - firstBeatAt);
  const credited = Math.min(reportedPositionSeconds, durationSeconds, sinceLastBeat, sinceFirstBeat);
  return Math.max(storedPositionSeconds, Math.floor(credited));
}

/** LearnerCourseStatus of the courses feature. `taken_down` (M28) is open to nobody but the owner's preview. */
export type CourseStatus = "draft" | "published" | "unpublished" | "taken_down";

export type PlayerMode = "visitor" | "learner" | "preview";

export interface PlayerAccessOptions {
  courseStatus: CourseStatus;
  /** Who is calling, from the session. */
  actor: { kind: "visitor" } | { kind: "user" };
  /** The caller owns this course (ownsCourse, M27). */
  isOwner: boolean;
  /** The caller has a course_progress row for this course. */
  started: boolean;
}

/**
 * How the caller may open a course's lessons, or null for not at all (404, the same as a missing course).
 * The course's owner previews it, drafts too, and nothing is saved (M8; per course since M27). Everyone else, other
 * authors included, needs a published course, or an unpublished one they already started (spec "When you change a course").
 * A taken-down course is closed to them all, started or not (M28).
 */
export function playerAccess(options: PlayerAccessOptions): PlayerMode | null {
  const { courseStatus, actor, isOwner, started } = options;
  if (isOwner) return "preview";
  if (courseStatus === "published") return actor.kind === "user" ? "learner" : "visitor";
  if (courseStatus === "unpublished" && actor.kind === "user" && started) return "learner";
  return null;
}

/** Whether a learner may write progress for a lesson of a course in this status (same rule, without preview). */
export function mayRecordProgress(options: { courseStatus: CourseStatus; started: boolean }) {
  const { courseStatus, started } = options;
  return courseStatus === "published" || (courseStatus === "unpublished" && started);
}

/** Percent done, worked out on read: completed visible lessons over visible lessons, rounded down (100 only when all are done). */
export function percentDone(options: { completed: number; total: number }) {
  const { completed, total } = options;
  if (total === 0) return 0;
  return Math.floor((Math.min(completed, total) * 100) / total);
}

/** The final exam opens once every visible lesson is done, and there is at least one (an empty course can't be finished, owner's rule). */
export function isExamUnlocked(options: { lessonCount: number; completedCount: number }) {
  const { lessonCount, completedCount } = options;
  return lessonCount > 0 && completedCount >= lessonCount;
}

export interface ContinueLessonOptions {
  /** Visible lesson ids in outline order. */
  lessonIds: readonly string[];
  completedIds: ReadonlySet<string>;
  lastLessonId: string | null;
}

/**
 * Where "Continue" goes: the last opened lesson if it is visible and not done, else the next one not done after it in
 * outline order, else the first not done in the course (a skipped lesson, or a removed last one). With every lesson
 * done: the last opened one if visible, else the first. Null when the course has no visible lessons.
 */
export function continueLessonId(options: ContinueLessonOptions) {
  const { lessonIds, completedIds, lastLessonId } = options;
  const notDone = (id: string) => !completedIds.has(id);
  const lastIndex = lastLessonId === null ? -1 : lessonIds.indexOf(lastLessonId);
  // From the last opened lesson on, itself included.
  const ahead = lastIndex === -1 ? undefined : lessonIds.slice(lastIndex).find(notDone);
  return ahead ?? lessonIds.find(notDone) ?? lessonIds[lastIndex] ?? lessonIds[0] ?? null;
}

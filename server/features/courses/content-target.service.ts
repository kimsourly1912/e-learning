import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isTriggerAbort } from "#server/utils/db-errors";
import { LIVE_CONTENT, UPDATE_CONTENT } from "./content-target";
import type { ContentTarget } from "./content-target";
import { findCourseUpdate, touchOpenUpdateStatement } from "./course-updates.repository";
import type { CourseUpdateRow } from "./course-updates.repository";
import { courseArchivedError, courseChangedError, courseNotFoundError, updateNotStartedError, versionConflictError } from "./courses.errors";
import { findCourse } from "./courses.repository";
import type { CourseRow } from "./courses.repository";
import { findLesson } from "./lessons.repository";
import { findQuestion } from "./questions.repository";
import { findSection } from "./sections.repository";

// Which content an author edit or read uses (M23, decision 0059). A draft is edited in the live tables, as before. A
// course that has left draft is edited only through its open update; with none, every edit is 409 UPDATE_NOT_STARTED.
// Author reads show the update while one is open, else the live course.
//
// This is also where ownership is decided (M27, decision 0067): the course is found only together with its owner, so
// someone else's course answers exactly what a missing one does.

export interface CourseTarget {
  content: ContentTarget;
  course: CourseRow;
  /** The open update, when the content is the update's. */
  update: CourseUpdateRow | null;
}

export interface ReadTargetOptions {
  db: Db;
  /** The author acting: the session's user id, or the API key's. */
  actorId: string;
  courseId: string;
}

/** Where an author write to this course goes. 404 COURSE_NOT_FOUND, also for another author's; 409 COURSE_ARCHIVED, UPDATE_NOT_STARTED for a course without one. */
export async function editTargetOf(options: ReadTargetOptions): Promise<CourseTarget> {
  const target = await readTargetOf(options);
  if (target.course.archivedAt !== null) throw courseArchivedError();
  if (target.course.status !== "draft" && !target.update) throw updateNotStartedError();
  return target;
}

/**
 * Where an author read of this course comes from: its open update, else the live course. 404 COURSE_NOT_FOUND, also for
 * another author's course.
 */
export async function readTargetOf(options: ReadTargetOptions): Promise<CourseTarget> {
  const { db, actorId, courseId } = options;
  const course = await findCourse({ db, id: courseId, ownerId: actorId });
  if (!course) throw courseNotFoundError();
  if (course.status === "draft") return { content: LIVE_CONTENT, course, update: null };
  const update = await findCourseUpdate({ db, courseId });
  return update ? { content: UPDATE_CONTENT, course, update } : { content: LIVE_CONTENT, course, update: null };
}

/**
 * What a replace of this course would be checked against (M26): its open update's version and id, else the course's
 * version. 404 COURSE_NOT_FOUND, also for another author's course; 409 COURSE_ARCHIVED.
 */
export async function replaceTargetOf(options: ReadTargetOptions) {
  const { course, update } = await readTargetOf(options);
  if (course.archivedAt !== null) throw courseArchivedError();
  return update ? { version: update.version, updateId: update.id } : { version: course.version, updateId: null };
}

export interface CheckReplaceTargetOptions extends ReadTargetOptions {
  expectedVersion: number;
  /** The private update that version belongs to, null for the course itself. */
  expectedUpdateId: string | null;
}

/**
 * Refuses a stale replace before work that costs something, such as opening picture links (decision 0073). Only an early
 * answer: the replace checks again, and its batch guard decides.
 */
export async function checkReplaceTarget(options: CheckReplaceTargetOptions) {
  const { expectedVersion, expectedUpdateId, ...target } = options;
  const { version, updateId } = await replaceTargetOf(target);
  if (version !== expectedVersion || updateId !== expectedUpdateId) throw versionConflictError(version);
}

type ContentKind = "section" | "lesson" | "question";

/**
 * The course of a section, lesson or question by its id, found in the live tables or in an update (a row added inside
 * an update exists only there). Undefined when neither has it, or when the course is another author's: the caller then
 * answers its usual "not found", so an id tells nothing.
 */
export async function courseIdOf(options: { db: Db; actorId: string; kind: ContentKind; id: string }) {
  const { db, actorId, kind, id } = options;
  for (const target of [LIVE_CONTENT, UPDATE_CONTENT]) {
    const row = kind === "section"
      ? await findSection({ db, target, id })
      : kind === "lesson" ? await findLesson({ db, target, id }) : await findQuestion({ db, target, id });
    if (row) return (await findCourse({ db, id: row.courseId, ownerId: actorId }))?.id;
  }
  return undefined;
}

/**
 * Runs a batch that writes a course's content. Archived meanwhile (another tab), the database refuses the write whatever
 * the path (triggers in migration 0026): 409 COURSE_ARCHIVED.
 */
export async function runCourseBatch(options: { db: Db; steps: BatchStep[] }) {
  try {
    await runBatch(options);
  } catch (error) {
    throw isTriggerAbort({ error, message: "COURSE_ARCHIVED" }) ? courseArchivedError() : error;
  }
}

export interface RunContentBatchOptions {
  db: Db;
  target: CourseTarget;
  steps: BatchStep[];
  now: number;
}

/**
 * Runs an author write's batch on its target. Inside an update, a guard that the update is still open comes first; if
 * it was published or discarded meanwhile the answer is 409 UPDATE_NOT_STARTED. A live write that a newly started
 * update's trigger refused (COURSE_UPDATE_OPEN) is 409 VERSION_CONFLICT: the page reloads and edits the update. Any
 * other guard failure is thrown for the service to explain.
 */
export async function runContentBatch(options: RunContentBatchOptions) {
  const { db, target, steps, now } = options;
  const courseId = target.course.id;
  const guard: BatchStep[] = target.update ? [{ statement: touchOpenUpdateStatement({ db, courseId, now }), expectRows: 1 }] : [];
  try {
    await runCourseBatch({ db, steps: [...guard, ...steps] });
  } catch (error) {
    if (isTriggerAbort({ error, message: "COURSE_UPDATE_OPEN" })) throw courseChangedError();
    if (target.update && isBatchGuardError(error) && !(await findCourseUpdate({ db, courseId }))) throw updateNotStartedError();
    throw error;
  }
}

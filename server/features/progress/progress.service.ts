import type { CarryoverInput, HeartbeatInput, MyLearningCourse } from "#shared/contracts/progress";
import { hiddenSlugFromTitle } from "#shared/courses";
import type { Actor } from "#server/auth/actor";
import { ownsCourse, requireUserId } from "#server/auth/actor";
import {
  courseNotFoundError,
  findPlayerCourse,
  findPlayerLessonPdfKey,
  findPlayerLessons,
  getPlayerLessonContent,
  loadDocumentTree,
  getPlayerOutline,
  lessonNotFoundError,
  listPlayerCourses,
  listVisibleLessons,
} from "#server/features/courses";
import type { PlayerCourse, PlayerLesson } from "#server/features/courses";
import { getPointsSummary, isReplayOwed, pointAwardSteps, pointReplaySteps } from "#server/features/points";
import type { PointsSummary, ReplayAward } from "#server/features/points";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { logError } from "#server/utils/log";
import { pdfNotFoundError, progressChangedError } from "./progress.errors";
import { isLessonLocked, toLessonPageView, toLessonStateView, toMyLearningCourse, toMyPoints } from "./progress.mappers";
import {
  CARRYOVER_ROWS_PER_STATEMENT,
  carryoverStatement,
  completeLessonStatement,
  courseActivityStatement,
  courseWorkStatement,
  ensureCourseStartedStatement,
  findCourseProgress,
  findLessonProgress,
  insertFirstBeatStatement,
  listCompletedLessons,
  listFinishedLessonsToPay,
  listMyCourseProgress,
  updateBeatStatement,
} from "./progress.repository";
import type { CourseProgressRow } from "./progress.repository";
import { creditBeat, isVideoDone, mayRecordProgress, playerAccess } from "./progress.rules";
import type { CourseStatus } from "./progress.rules";

// The lesson player and progress (plan M8). The user id always comes from the session actor. An owner's
// preview of their own course reads like a learner's page but saves nothing (owner's decision, Dec 11; per course since
// M27, decision 0067): no progress rows, so no ticks, no stats, no blocked draft delete, and no points (the points
// engine also refuses a course's owner on its own). On other authors' courses an author is a learner like anyone.

/** The signed-in learner whose progress in this course is saved, or null for a visitor or the owner's preview. */
export function savingLearnerId(options: { actor: Actor; courseOwnerId: string }) {
  const { actor, courseOwnerId } = options;
  return actor.kind === "user" && !ownsCourse({ actor, ownerId: courseOwnerId }) ? actor.userId : null;
}

export interface OpenLessonOptions {
  db: Db;
  /** R2: a document's render tree. */
  files: FileStore;
  actor: Actor;
  courseId: string;
  lessonId: string;
  now: number;
}

/**
 * A lesson page. Anyone may call it: a visitor gets the outline, videos and documents (M16, without the PDF), with
 * quizzes locked (no content sent). A signed-in learner starts the course here if it isn't started yet (any visible lesson starts it,
 * owner's decision Dec 11) and records the lesson for "continue". A draft, or an unpublished course the learner never
 * started, is 404 COURSE_NOT_FOUND, the same as a missing course; a removed or hidden lesson is 404 LESSON_NOT_FOUND.
 */
export async function openLesson(options: OpenLessonOptions) {
  const { db, files, actor, courseId, lessonId, now } = options;
  const course = await findPlayerCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  const learnerId = savingLearnerId({ actor, courseOwnerId: course.ownerId });
  const started = learnerId ? await findCourseProgress({ db, userId: learnerId, courseId: course.id }) : undefined;
  const mode = playerAccess({ courseStatus: course.status, actor, isOwner: ownsCourse({ actor, ownerId: course.ownerId }), started: started !== undefined });
  if (!mode) throw courseNotFoundError();

  // The content read returns only a visible lesson of this course, so a removed lesson or an empty quiz is 404.
  const [outline, content] = await Promise.all([
    getPlayerOutline({ db, courseId: course.id }),
    getPlayerLessonContent({ db, courseId: course.id, lessonId }),
  ]);
  if (!content) throw lessonNotFoundError();

  const { completedIds, positionSeconds } = mode === "learner" && learnerId
    ? await recordLessonVisit({ db, actor, userId: learnerId, courseId: course.id, lessonId, now })
    : { completedIds: new Set<string>(), positionSeconds: 0 };
  // A document's tree is read (or rebuilt) only when it will be sent.
  const document = content.type === "document" && !isLessonLocked({ mode, type: "document" })
    ? await loadDocumentTree({ files, ...content.document })
    : null;
  return toLessonPageView({ mode, course, outline, lessonId, content, document, completedIds, positionSeconds });
}

interface RecordLessonVisitOptions {
  db: Db;
  actor: Actor;
  /** The saving learner (savingLearnerId), never the course's owner. */
  userId: string;
  courseId: string;
  lessonId: string;
  now: number;
}

/**
 * A learner opened a lesson (the player, or its public page after load): pays points still owed from before
 * email verification, starts the course if needed and records the lesson for "Continue" (courseActivityStatement).
 * Returns the course's completed lesson ids and this lesson's credited video position.
 */
async function recordLessonVisit(options: RecordLessonVisitOptions) {
  const { db, actor, userId, courseId, lessonId, now } = options;
  await payOwedReplay({ db, actor, now });
  const [completed, lessonRow] = await Promise.all([
    listCompletedLessons({ db, userId, courseId }),
    findLessonProgress({ db, userId, lessonId }),
  ]);
  await runBatch({ db, steps: [{ statement: courseActivityStatement({ db, userId, courseId, lessonId, now }) }] });
  return { completedIds: new Set(completed.map((row) => row.lessonId)), positionSeconds: lessonRow?.videoPositionSeconds ?? 0 };
}

export interface GetLessonStateOptions {
  db: Db;
  actor: Actor;
  courseId: string;
  lessonId: string;
  now: number;
}

/**
 * The signed-in caller's state of one lesson, asked by the public lesson page after it loads (M16, like me.summary
 * in decision 0041: the page itself is the same for everyone). For a learner it is a lesson open: it starts the course
 * and updates "Continue" exactly as openLesson does (docs/markdown-lessons.md, "Changed by the spike" item 13). The
 * course owner's preview saves nothing. The same access as the player: 404 COURSE_NOT_FOUND for a course the caller may not
 * open, 404 LESSON_NOT_FOUND for an id that isn't a visible lesson of it.
 */
export async function getLessonState(options: GetLessonStateOptions) {
  const { db, actor, courseId, lessonId, now } = options;
  requireUserId(actor);
  const course = await findPlayerCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  const learnerId = savingLearnerId({ actor, courseOwnerId: course.ownerId });
  const started = learnerId ? await findCourseProgress({ db, userId: learnerId, courseId: course.id }) : undefined;
  const mode = playerAccess({ courseStatus: course.status, actor, isOwner: ownsCourse({ actor, ownerId: course.ownerId }), started: started !== undefined });
  if (mode !== "learner" && mode !== "preview") throw courseNotFoundError();

  const outline = await getPlayerOutline({ db, courseId: course.id });
  const lesson = outline.sections.flatMap((section) => section.lessons).find((item) => item.id === lessonId);
  if (!lesson) throw lessonNotFoundError();
  const [pdfKey, visit] = await Promise.all([
    findPlayerLessonPdfKey({ db, courseId: course.id, lessonId: lesson.id }),
    mode === "learner" && learnerId
      ? recordLessonVisit({ db, actor, userId: learnerId, courseId: course.id, lessonId: lesson.id, now })
      : { completedIds: new Set<string>(), positionSeconds: 0 },
  ]);
  return toLessonStateView({ mode, outline, lessonId: lesson.id, ...visit, hasPdf: pdfKey !== null });
}

type LessonToRecord = { preview: true } | ({ preview: false } & LearnerLesson);

interface LearnerLesson {
  lesson: PlayerLesson;
  /** The learner already has a course_progress row for its course. */
  started: boolean;
}

/**
 * A visible lesson of the wanted type that this learner may write progress for: its course is published, or
 * unpublished and already started. Anything else is 404 LESSON_NOT_FOUND, so nothing tells a learner more. For the
 * course's owner it is a preview, which records nothing.
 */
async function requireLessonToRecord(options: { db: Db; actor: Actor; lessonId: string; type: PlayerLesson["type"] }): Promise<LessonToRecord> {
  const { db, actor, lessonId, type } = options;
  const userId = requireUserId(actor);
  const [lesson] = await findPlayerLessons({ db, ids: [lessonId] });
  if (!lesson || lesson.type !== type) throw lessonNotFoundError();
  if (ownsCourse({ actor, ownerId: lesson.courseOwnerId })) return { preview: true };
  const started = (await findCourseProgress({ db, userId, courseId: lesson.courseId })) !== undefined;
  if (!mayRecordProgress({ courseStatus: lesson.courseStatus, started })) throw lessonNotFoundError();
  return { preview: false, lesson, started };
}

export interface RecordHeartbeatOptions {
  db: Db;
  actor: Actor;
  input: HeartbeatInput;
  now: number;
}

/**
 * One heartbeat from the video player. The server credits at most the real time since the last accepted beat (up to
 * 2x for faster playback) plus a margin, keeps the highest position, and at 90% completes the lesson and pays its
 * points in the same batch. The write is a compare-and-set on last_beat_at: if another tab's beat came in between, the
 * whole batch rolls back (409 PROGRESS_CHANGED) and the player simply sends its next beat. A beat never moves "Continue"
 * in a course already started: a video's last one may arrive after the next lesson opened (decision 0083).
 */
export async function recordHeartbeat(options: RecordHeartbeatOptions) {
  const { db, actor, input, now } = options;
  const userId = requireUserId(actor);
  const { lessonId, positionSeconds: reported } = input;
  const found = await requireLessonToRecord({ db, actor, lessonId, type: "video" });
  if (found.preview) return { positionSeconds: 0, completed: false, saved: false };
  const { lesson, started } = found;
  const row = await findLessonProgress({ db, userId, lessonId });

  const positionSeconds = creditBeat({
    storedPositionSeconds: row?.videoPositionSeconds ?? 0,
    lastBeatAt: row?.lastBeatAt ?? null,
    // A video lesson's row is made by its first beat (or by a carryover, already done), so its creation time is
    // when this learner started watching it.
    firstBeatAt: row?.createdAt ?? null,
    reportedPositionSeconds: reported,
    durationSeconds: lesson.durationSeconds,
    now,
  });
  const alreadyDone = row?.completedAt != null;
  const complete = !alreadyDone && isVideoDone({ positionSeconds, durationSeconds: lesson.durationSeconds });

  const steps: BatchStep[] = [];
  if (!started || complete) {
    steps.push({ statement: courseWorkStatement({ db, userId, courseId: lesson.courseId, lessonId, now }) });
  }
  steps.push({
    statement: row
      ? updateBeatStatement({ db, userId, lessonId, expectedLastBeatAt: row.lastBeatAt, positionSeconds, complete, now })
      : insertFirstBeatStatement({ db, userId, courseId: lesson.courseId, lessonId, positionSeconds, complete, now }),
    expectRows: 1,
  });
  if (complete) steps.push(...pointAwardSteps({ db, actor, courseOwnerId: lesson.courseOwnerId, reason: "lesson_done", itemKey: lessonId, now }));

  try {
    await runBatch({ db, steps });
  } catch (error) {
    if (isBatchGuardError(error)) throw progressChangedError();
    throw error;
  }
  return { positionSeconds, completed: alreadyDone || complete, saved: true };
}

export interface CompleteDocumentOptions {
  db: Db;
  actor: Actor;
  lessonId: string;
  now: number;
}

/**
 * "Mark as complete" on a document lesson. Pays its points in the same batch, only when this call is the one that
 * completed it: the write changes no row for a lesson already done, and the guard then rolls the points back too.
 * A double click or a retry is answered as done.
 */
export async function completeDocument(options: CompleteDocumentOptions) {
  const { db, actor, lessonId, now } = options;
  const userId = requireUserId(actor);
  const found = await requireLessonToRecord({ db, actor, lessonId, type: "document" });
  if (found.preview) return { completed: false, saved: false };
  const { lesson } = found;
  const row = await findLessonProgress({ db, userId, lessonId });
  if (row?.completedAt != null) return { completed: true, saved: true };

  try {
    await runBatch({
      db,
      steps: [
        { statement: courseWorkStatement({ db, userId, courseId: lesson.courseId, lessonId, now }) },
        { statement: completeLessonStatement({ db, userId, courseId: lesson.courseId, lessonId, via: "document", now }), expectRows: 1 },
        ...pointAwardSteps({ db, actor, courseOwnerId: lesson.courseOwnerId, reason: "lesson_done", itemKey: lessonId, now }),
      ],
    });
  } catch (error) {
    // Another request completed it between the read and the write: it is done, and that request paid.
    if (!isBatchGuardError(error)) throw error;
  }
  return { completed: true, saved: true };
}

export interface CarryOverOptions {
  db: Db;
  actor: Actor;
  input: CarryoverInput;
  now: number;
}

/**
 * Videos a visitor watched before signing up or in, sent from the browser's list, marked done as 'carryover'
 * (spec "Rules for visitor access", owner's decision Dec 11). Only visible video lessons of courses the learner may
 * open, and doesn't own, count; others are skipped without an error, since the list comes from the browser. Starts each course that
 * isn't started yet. Pays nothing: no points and no streak day (pointAwardSteps is never called here).
 */
export async function carryOver(options: CarryOverOptions) {
  const { db, actor, input, now } = options;
  const userId = requireUserId(actor);
  const [lessons, startedRows, completedRows] = await Promise.all([
    findPlayerLessons({ db, ids: input.lessonIds }),
    listMyCourseProgress({ db, userId }),
    listCompletedLessons({ db, userId }),
  ]);
  const startedIds = new Set(startedRows.map((row) => row.courseId));
  const completedIds = new Set(completedRows.map((row) => row.lessonId));
  const rows = lessons
    .filter((lesson) => lesson.type === "video" && !completedIds.has(lesson.id))
    .filter((lesson) => !ownsCourse({ actor, ownerId: lesson.courseOwnerId }))
    .filter((lesson) => mayRecordProgress({ courseStatus: lesson.courseStatus, started: startedIds.has(lesson.courseId) }))
    .map((lesson) => ({ courseId: lesson.courseId, lessonId: lesson.id }));
  if (rows.length === 0) return { carriedOver: 0 };

  const steps: BatchStep[] = [...new Set(rows.map((row) => row.courseId))]
    .filter((courseId) => !startedIds.has(courseId))
    .map((courseId) => ({ statement: ensureCourseStartedStatement({ db, userId, courseId, now }) }));
  for (let start = 0; start < rows.length; start += CARRYOVER_ROWS_PER_STATEMENT) {
    steps.push({ statement: carryoverStatement({ db, userId, lessons: rows.slice(start, start + CARRYOVER_ROWS_PER_STATEMENT), now }) });
  }
  await runBatch({ db, steps });
  return { carriedOver: rows.length };
}

interface StartedCourse {
  course: PlayerCourse;
  progress: CourseProgressRow;
}

/**
 * The learner's started courses they may still study, most recent activity first. A course leaves when it is no
 * longer published or unpublished (it is never a draft once started; checked anyway).
 */
async function listStartedCourses(options: { db: Db; userId: string }): Promise<StartedCourse[]> {
  const { db, userId } = options;
  const progressRows = await listMyCourseProgress({ db, userId });
  const courses = await listPlayerCourses({ db, ids: progressRows.map((row) => row.courseId) });
  const coursesById = new Map(courses.map((course) => [course.id, course]));
  return progressRows.flatMap((progress) => {
    const course = coursesById.get(progress.courseId);
    if (!course || !mayRecordProgress({ courseStatus: course.status, started: true })) return [];
    return [{ course, progress }];
  });
}

/**
 * My learning's view of each course (percent done, where "Continue" goes), the one way both callers count it. The done
 * lessons' ids stay beside the view: only the signed-in summary sends them.
 */
async function toCourseViews(options: { db: Db; userId: string; started: readonly StartedCourse[] }) {
  const { db, userId, started } = options;
  if (started.length === 0) return [];
  const [lessonsByCourse, completedRows] = await Promise.all([
    listVisibleLessons({ db, courseIds: started.map((item) => item.course.id) }),
    listCompletedLessons({ db, userId }),
  ]);
  const completedIds = new Set(completedRows.map((row) => row.lessonId));
  return started.map(({ course, progress }) => {
    const lessons = lessonsByCourse.get(course.id) ?? [];
    return {
      courseId: course.id,
      examEnabled: course.examEnabled,
      completedLessonIds: lessons.filter((lesson) => completedIds.has(lesson.id)).map((lesson) => lesson.id),
      view: toMyLearningCourse({ course, progress, lessons, completedIds }),
    };
  });
}

/**
 * The learner's courses: in progress (most recent first), and finished (final exam passed, from M10); and their
 * points, this week's points, streak and badges (M12).
 */
export async function getMyLearning(options: { db: Db; actor: Actor; now: number }) {
  const { db, actor, now } = options;
  const userId = requireUserId(actor);
  await payOwedReplay({ db, actor, now });
  const started = await listStartedCourses({ db, userId });
  const [courses, summary] = await Promise.all([toCourseViews({ db, userId, started }), getPointsSummary({ db, userId, now })]);
  const views = courses.map((item) => item.view);
  return {
    inProgress: views.filter((view) => view.completedAt === null),
    finished: views.filter((view) => view.completedAt !== null),
    points: toMyPoints({ summary, emailVerified: actor.kind === "user" && actor.emailVerified }),
  };
}

export interface MyCourseSummaryOptions {
  db: Db;
  actor: Actor;
  /** Only a filter from the page: a course the learner didn't start, or may not study, finds nothing. */
  courseIds: readonly string[];
  now: number;
}

export interface MyCourseSummary {
  /** The asked-for courses the learner started and may study, with their course id and exam switch for other features. */
  courses: { courseId: string; examEnabled: boolean; completedLessonIds: string[]; view: MyLearningCourse }[];
  /** The most recently active course in progress that has a lesson to open, or null. */
  continueCourse: MyLearningCourse | null;
  points: PointsSummary;
}

/**
 * The signed-in summary's progress part: the same course views, "Continue" lesson and points as My learning, for the
 * courses on one page and the course to resume. Read only (owner's decision, Dec 14): it doesn't pay points owed from
 * before email verification, so until My learning pays them the total here can be lower.
 */
export async function getMyCourseSummary(options: MyCourseSummaryOptions): Promise<MyCourseSummary> {
  const { db, actor, courseIds, now } = options;
  const userId = requireUserId(actor);
  const wanted = new Set(courseIds);
  const started = await listStartedCourses({ db, userId });
  // Only the asked-for courses and the ones in progress (for "Continue") are counted.
  const counted = started.filter((item) => wanted.has(item.course.id) || item.progress.completedAt === null);
  const [courses, summary] = await Promise.all([
    toCourseViews({ db, userId, started: counted }),
    getPointsSummary({ db, userId, now }),
  ]);
  return {
    courses: courses.filter((item) => wanted.has(item.view.id)),
    continueCourse: courses.find((item) => item.view.completedAt === null && item.view.continueLessonId !== null)?.view ?? null,
    points: summary,
  };
}

export interface DownloadDocumentOptions {
  db: Db;
  actor: Actor;
  files: FileStore;
  courseId: string;
  lessonId: string;
}

/**
 * A document lesson's PDF, read from private R2 and sent through the Worker after the session and access check
 * (spec "Document lessons": never a public, permanent link). The same access rule as the lesson page; a course's
 * owner may download from it in any state (preview).
 */
export async function downloadDocument(options: DownloadDocumentOptions) {
  const { db, actor, files, courseId, lessonId } = options;
  requireUserId(actor);
  const course = await findPlayerCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  const learnerId = savingLearnerId({ actor, courseOwnerId: course.ownerId });
  const started = learnerId ? (await findCourseProgress({ db, userId: learnerId, courseId: course.id })) !== undefined : false;
  if (!playerAccess({ courseStatus: course.status, actor, isOwner: ownsCourse({ actor, ownerId: course.ownerId }), started })) throw courseNotFoundError();

  const key = await findPlayerLessonPdfKey({ db, courseId: course.id, lessonId });
  const blob = key ? await files.get(key) : null;
  if (!blob) throw pdfNotFoundError();
  return new File([blob], `${hiddenSlugFromTitle({ title: course.title, fallback: "course" })}.pdf`, { type: "application/pdf" });
}

export interface MayReadCourseFilesOptions {
  db: Db;
  actor: Actor;
  course: { id: string; status: CourseStatus };
}

/**
 * Whether the caller may read a course's learner files (images a visible document shows): a
 * signed-in learner if the course is published or they started it. A visitor reads only public files (a published
 * course's document images, decided by findStoredFile's isPublic, M16), never through this check.
 */
export async function mayReadCourseFiles(options: MayReadCourseFilesOptions) {
  const { db, actor, course } = options;
  if (actor.kind !== "user") return false;
  if (course.status === "published") return true;
  if (course.status !== "unpublished") return false;
  return (await findCourseProgress({ db, userId: actor.userId, courseId: course.id })) !== undefined;
}

export interface FindOpenCourseOptions {
  db: Db;
  actor: Actor;
  courseId: string;
}

/**
 * The course when the caller may open it now, by the lesson page's own rule (playerAccess), and whether they own it. Null for
 * a missing course, someone else's draft, a taken-down one, and an unpublished one they never started.
 */
export async function findOpenCourse(options: FindOpenCourseOptions) {
  const { db, actor, courseId } = options;
  const course = await findPlayerCourse({ db, id: courseId });
  if (!course) return null;
  const isOwner = ownsCourse({ actor, ownerId: course.ownerId });
  const started = actor.kind === "user" && (await findCourseProgress({ db, userId: actor.userId, courseId })) !== undefined;
  return playerAccess({ courseStatus: course.status, actor, isOwner, started }) ? { course, isOwner } : null;
}

export interface PayLearningBeforeVerificationOptions {
  db: Db;
  /** The session's actor, just verified. */
  actor: Actor;
  now: number;
}

/**
 * Pays the lessons and quizzes a learner finished before verifying their email (decision 0006), run when they verify:
 * a video or document lesson as lesson_done (5), a quiz lesson as quiz_first_pass (20: a quiz lesson completes only on
 * its first pass), never a carried-over video. No streak day (agreed). The points engine picks which lessons fit the
 * day's lesson cap. Safe to run twice: the ledger key pays each item once.
 */
export async function payLearningBeforeVerification(options: PayLearningBeforeVerificationOptions) {
  const { db, actor, now } = options;
  if (actor.kind !== "user") return { paid: 0 };
  // Progress rows exist only for lessons of other authors' courses, so there is nothing of the learner's own to skip.
  const { userId } = actor;
  const rows = await listFinishedLessonsToPay({ db, userId });
  const awards: ReplayAward[] = rows.map((row) => ({
    reason: row.completedVia === "quiz" ? "quiz_first_pass" : "lesson_done",
    itemKey: row.lessonId,
    doneAt: row.completedAt ?? now,
  }));
  const steps = pointReplaySteps({ db, actor, awards, now });
  if (steps.length > 0) await runBatch({ db, steps });
  return { paid: awards.length };
}

/**
 * Runs the verify replay again when it is still owed (M12 review): the hook at verification only logs a failure, so
 * the learner's next My learning read or lesson open pays it. A failure here is logged too and never blocks the page.
 */
async function payOwedReplay(options: PayLearningBeforeVerificationOptions) {
  const { db, actor, now } = options;
  try {
    if (await isReplayOwed({ db, actor })) await payLearningBeforeVerification({ db, actor, now });
  } catch (error) {
    logError({
      message: "points before verification not paid on a later visit",
      error,
      fields: { userId: actor.kind === "user" ? actor.userId : null },
    });
  }
}

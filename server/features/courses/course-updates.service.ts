import type { CourseUpdateReview, CourseUpdateWarning } from "#shared/contracts/course-update";
import type { PublishProblem } from "#shared/courses";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { LIVE_CONTENT, UPDATE_CONTENT } from "./content-target";
import type { ContentTarget } from "./content-target";
import { runCourseBatch } from "./content-target.service";
import { changedCourseFields, changesContent, compareRows, unusedKeys } from "./course-update.rules";
import {
  applyUpdateContentStatements,
  applyUpdateToCourseStatement,
  claimUpdateForPublishStatement,
  COMPARED_FIELDS,
  CONTENT_FIELDS,
  deleteCourseUpdateStatement,
  findCourseUpdate,
  startUpdateStatements,
} from "./course-updates.repository";
import type { CourseUpdateRow } from "./course-updates.repository";
import {
  courseArchivedError,
  courseIsDraftError,
  courseNotFoundError,
  courseNotReadyError,
  courseTakenDownError,
  updateAlreadyOpenError,
  updateNotFoundError,
  versionConflictError,
} from "./courses.errors";
import { toCourseUpdateInfo } from "./courses.mappers";
import { findCourse } from "./courses.repository";
import type { CourseRow } from "./courses.repository";
import { getCourseView } from "./courses.service";
import type { AuthorContext } from "./courses.types";
import { documentTreeKey, lessonFileKeys, lessonUploadKeys } from "./document.rules";
import { r2DeleteSteps } from "./files.service";
import { listLessonFilesOfCourse, listLiveLessonsOfCourse } from "./lessons.repository";
import type { LessonRow } from "./lessons.repository";
import { countLiveExamPool, listLiveQuestionsOfCourse } from "./questions.repository";
import type { QuestionRow } from "./questions.repository";
import { listLiveSections } from "./sections.repository";
import type { SectionRow } from "./sections.repository";

// Private updates of a course that has left draft (M23, decision 0059). Start copies the live course into the update
// tables with the same ids; the usual author procedures then edit the update (content-target.service.ts); publish
// applies it to the live tables in one batch, and discard throws it away. Learners only ever read the live tables.

export interface CourseUpdateVersionInput {
  courseId: string;
  expectedVersion: number;
}

interface CourseUpdateOptions extends AuthorContext {
  input: CourseUpdateVersionInput;
}

async function requireCourse(options: { db: Db; actorId: string; courseId: string }) {
  const { db, actorId, courseId } = options;
  const course = await findCourse({ db, id: courseId, ownerId: actorId });
  if (!course) throw courseNotFoundError();
  return course;
}

/** The same for a write: 409 COURSE_ARCHIVED for an archived course (decision 0086). */
async function requireOpenCourse(options: { db: Db; actorId: string; courseId: string }) {
  const course = await requireCourse(options);
  if (course.archivedAt !== null) throw courseArchivedError();
  return course;
}

interface RequireUpdateOptions {
  db: Db;
  courseId: string;
}

async function requireUpdate(options: RequireUpdateOptions) {
  const { db, courseId } = options;
  const update = await findCourseUpdate({ db, courseId });
  if (!update) throw updateNotFoundError();
  return update;
}

/**
 * Opens the course's update: one batch inserts the course_updates row (only while the course has left draft, is at
 * `expectedVersion` and has no update) and copies its live sections, lessons and questions with their ids and versions;
 * removed rows stay behind. 409 INVALID_STATE for a draft, UPDATE_ALREADY_OPEN, VERSION_CONFLICT for a stale version.
 */
export async function startCourseUpdate(options: CourseUpdateOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const { courseId, expectedVersion } = input;
  const course = await requireOpenCourse({ db, actorId, courseId });
  const explain = async (latest: CourseRow) => {
    if (latest.status === "draft") return courseIsDraftError();
    if (await findCourseUpdate({ db, courseId })) return updateAlreadyOpenError();
    return versionConflictError(latest.version);
  };
  if (course.status === "draft" || course.version !== expectedVersion) throw await explain(course);
  if (await findCourseUpdate({ db, courseId })) throw updateAlreadyOpenError();

  const updateId = newId();
  const start = startUpdateStatements({ db, courseId, updateId, expectedVersion, now });
  try {
    await runCourseBatch({
      db,
      steps: [
        { statement: start.course, expectRows: 1 },
        { statement: start.sectionRows },
        { statement: start.lessonRows },
        { statement: start.questionRows },
        {
          statement: auditEventStatement({
            db, actorId, action: "courseUpdate.start", targetType: "course", targetId: courseId, metadata: { updateId }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    throw await explain(await requireOpenCourse({ db, actorId, courseId }));
  }
  return getCourseView({ db, actorId, id: courseId });
}

/** The open update's id and versions. 404 COURSE_NOT_FOUND, UPDATE_NOT_FOUND. */
export async function getCourseUpdate(options: { db: Db; actorId: string; courseId: string }) {
  const { db, actorId, courseId } = options;
  await requireCourse({ db, actorId, courseId });
  return toCourseUpdateInfo(await requireUpdate({ db, courseId }));
}

interface ContentRows {
  sections: SectionRow[];
  lessons: LessonRow[];
  questions: QuestionRow[];
  examPool: number;
}

interface ContentRowsOptions {
  db: Db;
  target: ContentTarget;
  courseId: string;
}

async function contentRows(options: ContentRowsOptions): Promise<ContentRows> {
  const { db, target, courseId } = options;
  const [sections, lessons, questions, examPool] = await Promise.all([
    listLiveSections({ db, target, courseId }),
    listLiveLessonsOfCourse({ db, target, courseId }),
    listLiveQuestionsOfCourse({ db, target, courseId }),
    countLiveExamPool({ db, target, courseId }),
  ]);
  return { sections, lessons, questions, examPool };
}

/** What publishing the update changes, row by row: the review's lists and publish's file and audit facts. */
function compareContent(options: { course: CourseRow; update: CourseUpdateRow; live: ContentRows; next: ContentRows }) {
  const { course, update, live, next } = options;
  return {
    courseFields: changedCourseFields({ live: course, update }),
    sections: compareRows({ live: live.sections, update: next.sections, fields: COMPARED_FIELDS.sections }),
    lessons: compareRows({ live: live.lessons, update: next.lessons, fields: COMPARED_FIELDS.lessons }),
    questions: compareRows({ live: live.questions, update: next.questions, fields: COMPARED_FIELDS.questions }),
  };
}

type ContentComparison = ReturnType<typeof compareContent>;

function sectionRef(row: SectionRow) {
  return { id: row.id, title: row.title };
}

function lessonRef(row: LessonRow) {
  return { id: row.id, title: row.title, type: row.type };
}

interface RefsOfOptions<T, R> {
  changes: { added: T[]; changed: { row: T; fields: string[] }[]; removed: T[] };
  ref: (row: T) => R;
}

function refsOf<T, R>(options: RefsOfOptions<T, R>) {
  const { changes, ref } = options;
  return {
    added: changes.added.map(ref),
    changed: changes.changed.map((entry) => ({ item: ref(entry.row), fields: entry.fields })),
    removed: changes.removed.map(ref),
  };
}

export interface ReviewCourseUpdateOptions {
  db: Db;
  actorId: string;
  courseId: string;
  /** Learners who started the course and haven't completed it (the progress feature's count; passed in, so the
   * courses feature doesn't import progress, which imports courses). */
  countLearnersInProgress: (options: { db: Db; courseId: string }) => Promise<number>;
}

/**
 * What publishing the update would change, compared with the live course now: course detail fields; sections, lessons
 * and questions added, changed (field names, no text diff in v1) and removed; the exam pool before and after; what
 * blocks publishing; and a warning with the number of learners in progress when lessons are added or removed
 * (publishing is still allowed). Returns the update version it describes, for publish to send.
 */
export async function reviewCourseUpdate(options: ReviewCourseUpdateOptions): Promise<CourseUpdateReview> {
  const { db, actorId, courseId, countLearnersInProgress } = options;
  const course = await requireCourse({ db, actorId, courseId });
  const update = await requireUpdate({ db, courseId });
  const [live, next, view] = await Promise.all([
    contentRows({ db, target: LIVE_CONTENT, courseId }),
    contentRows({ db, target: UPDATE_CONTENT, courseId }),
    getCourseView({ db, actorId, id: courseId }),
  ]);
  const compared = compareContent({ course, update, live, next });
  const lessonTitles = new Map([...live.lessons, ...next.lessons].map((row) => [row.id, row.title]));
  const questionRef = (row: QuestionRow) => ({
    id: row.id,
    prompt: row.prompt,
    pool: row.pool,
    lessonTitle: row.lessonId === null ? null : (lessonTitles.get(row.lessonId) ?? null),
  });

  const warnings: CourseUpdateWarning[] = [];
  const { added, removed } = compared.lessons;
  if (added.length > 0 || removed.length > 0) {
    const learnersInProgress = await countLearnersInProgress({ db, courseId });
    if (added.length > 0) warnings.push({ code: "LESSONS_ADDED", lessons: added.length, learnersInProgress });
    if (removed.length > 0) warnings.push({ code: "LESSONS_REMOVED", lessons: removed.length, learnersInProgress });
  }
  return {
    // Read before the rows: if the update moved on meanwhile, publish with this version is refused.
    version: update.version,
    liveVersion: course.version,
    courseFields: compared.courseFields,
    sections: refsOf({ changes: compared.sections, ref: sectionRef }),
    lessons: refsOf({ changes: compared.lessons, ref: lessonRef }),
    questions: refsOf({ changes: compared.questions, ref: questionRef }),
    examPool: { before: live.examPool, after: next.examPool },
    problems: view.publishProblems,
    warnings,
  };
}

/**
 * The R2 keys publish frees: the old cover, files of lessons that stay but no longer use them (images, PDF), the render
 * tree of each lesson whose content changes (its version moves on), and of each lesson removed. Removed lessons keep
 * their images and PDF (learners' history may point at them), as when a live lesson is removed today.
 */
function filesFreedByPublish(options: { course: CourseRow; update: CourseUpdateRow; live: ContentRows; compared: ContentComparison }) {
  const { course, update, live, compared } = options;
  const liveById = new Map(live.lessons.map((row) => [row.id, row]));
  const changedById = new Map(compared.lessons.changed.map((entry) => [entry.row.id, entry]));
  const kept = live.lessons.filter((row) => !compared.lessons.removed.includes(row));
  const nextKeys = [update.coverKey];
  for (const lesson of kept) {
    const changed = changedById.get(lesson.id);
    const row = changed?.row ?? lesson;
    const version = changed && changesContent({ changedFields: changed.fields, contentFields: CONTENT_FIELDS.lessons }) ? lesson.version + 1 : lesson.version;
    nextKeys.push(...lessonFileKeys({ ...row, version }));
  }
  const freed = unusedKeys({ before: [course.coverKey, ...kept.flatMap(lessonFileKeys)], after: nextKeys });
  const removedTrees = compared.lessons.removed
    .filter((row) => liveById.get(row.id)?.documentBody !== null)
    .map((row) => documentTreeKey({ lessonId: row.id, version: row.version }));
  return [...freed, ...removedTrees];
}

function countsOf(compared: ContentComparison) {
  const counts: Record<string, number> = {};
  for (const kind of ["sections", "lessons", "questions"] as const) {
    counts[`${kind}Added`] = compared[kind].added.length;
    counts[`${kind}Changed`] = compared[kind].changed.length;
    counts[`${kind}Removed`] = compared[kind].removed.length;
  }
  return counts;
}

/**
 * Publishes the update in one batch: (1) claim it (applying = 1) only at `expectedVersion`, based on the live version
 * as it is now and ready by the publish rules on its own rows; (2) the live course row takes its details (version on,
 * status unchanged); (3) set-based statements change, add and soft-remove live rows (ids stay, unchanged rows keep
 * their version); (4) R2 deletes for files only the old live course used; (5) an audit row with counts; (6) the update
 * goes. 409 VERSION_CONFLICT (stale review, or the live course moved), COURSE_NOT_READY with the problems, COURSE_TAKEN_DOWN (M28).
 */
export async function publishCourseUpdate(options: CourseUpdateOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now, afterCommit } = context;
  const { courseId, expectedVersion } = input;
  const course = await requireOpenCourse({ db, actorId, courseId });
  const update = await requireUpdate({ db, courseId });
  if (course.takenDownAt !== null) throw courseTakenDownError();
  if (update.version !== expectedVersion || update.baseVersion !== course.version) throw versionConflictError(update.version);
  const view = await getCourseView({ db, actorId, id: courseId });
  if (view.publishProblems.length > 0) throw courseNotReadyError(view.publishProblems);

  const [live, next] = await Promise.all([contentRows({ db, target: LIVE_CONTENT, courseId }), contentRows({
    db,
    target: UPDATE_CONTENT,
    courseId,
  })]);
  const compared = compareContent({ course, update, live, next });
  const r2 = r2DeleteSteps({ db, keys: filesFreedByPublish({ course, update, live, compared }), now });
  try {
    await runCourseBatch({
      db,
      steps: [
        { statement: claimUpdateForPublishStatement({ db, courseId, expectedVersion }), expectRows: 1 },
        { statement: applyUpdateToCourseStatement({ db, update, now }), expectRows: 1 },
        ...applyUpdateContentStatements({ db, courseId, now }).map((statement) => ({ statement })),
        ...r2.steps,
        {
          statement: auditEventStatement({
            db,
            actorId,
            action: "courseUpdate.publish",
            targetType: "course",
            targetId: courseId,
            metadata: { updateId: update.id, courseFields: compared.courseFields.length, ...countsOf(compared) },
            requestId,
            now,
          }),
        },
        // The claim (step 1) already holds the version; this only drops the applied update.
        { statement: deleteCourseUpdateStatement({ db, courseId }), expectRows: 1 },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    throw await publishFailure({ db, actorId, courseId, expectedVersion });
  }
  afterCommit(r2.ids);
  return getCourseView({ db, actorId, id: courseId });
}

/** Why the claim matched no row: the update is gone, moved on, or based on an older live course; else not ready. */
async function publishFailure(options: { db: Db; actorId: string; courseId: string; expectedVersion: number }) {
  const { db, actorId, courseId, expectedVersion } = options;
  const course = await requireOpenCourse({ db, actorId, courseId });
  const update = await findCourseUpdate({ db, courseId });
  if (!update) return updateNotFoundError();
  if (course.takenDownAt !== null) return courseTakenDownError();
  if (update.version !== expectedVersion || update.baseVersion !== course.version) return versionConflictError(update.version);
  const problems: PublishProblem[] = (await getCourseView({ db, actorId, id: courseId })).publishProblems;
  return problems.length > 0 ? courseNotReadyError(problems) : versionConflictError(update.version);
}

/**
 * Throws the update away in one batch: the course_updates row at `expectedVersion` (its rows go with it, cascade), R2
 * deletes for files only the update used (no live row, removed ones included, points at them), and an audit row. Its
 * render trees go with the daily sweep. 409 VERSION_CONFLICT; 404 UPDATE_NOT_FOUND.
 */
export async function discardCourseUpdate(options: CourseUpdateOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now, afterCommit } = context;
  const { courseId, expectedVersion } = input;
  const course = await requireOpenCourse({ db, actorId, courseId });
  const update = await requireUpdate({ db, courseId });
  if (update.version !== expectedVersion) throw versionConflictError(update.version);

  const [liveFiles, updateFiles] = await Promise.all([
    listLessonFilesOfCourse({ db, target: LIVE_CONTENT, courseId }),
    listLessonFilesOfCourse({ db, target: UPDATE_CONTENT, courseId }),
  ]);
  // Images and PDFs only: live trees stay with their lessons, and the update's go with the daily sweep.
  const keys = unusedKeys({
    before: [update.coverKey, ...updateFiles.flatMap(lessonUploadKeys)],
    after: [course.coverKey, ...liveFiles.flatMap(lessonUploadKeys)],
  });
  const r2 = r2DeleteSteps({ db, keys, now });
  try {
    await runCourseBatch({
      db,
      steps: [
        { statement: deleteCourseUpdateStatement({ db, courseId, expectedVersion }), expectRows: 1 },
        ...r2.steps,
        {
          statement: auditEventStatement({
            db, actorId, action: "courseUpdate.discard", targetType: "course", targetId: courseId, metadata: { updateId: update.id }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCourseUpdate({ db, courseId });
    throw latest ? versionConflictError(latest.version) : updateNotFoundError();
  }
  afterCommit(r2.ids);
  return getCourseView({ db, actorId, id: courseId });
}

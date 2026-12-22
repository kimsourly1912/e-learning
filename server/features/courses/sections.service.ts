import type {
  SectionArrangeInput,
  SectionCreateInput,
  SectionRemoveInput,
  SectionReorderInput,
  SectionUpdateInput,
} from "#shared/contracts/section";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import { examPoolMinimum } from "#shared/questions";
import { LIVE_CONTENT } from "./content-target";
import { courseIdOf, editTargetOf, runContentBatch } from "./content-target.service";
import type { CourseTarget } from "./content-target.service";
import { updateCourseUpdateStatement } from "./course-updates.repository";
import { courseNotFoundError, examPoolTooSmallError, sectionNotFoundError, staleOrderError, versionConflictError } from "./courses.errors";
import { updateCourseStatement } from "./courses.repository";
import { getCourseView } from "./courses.service";
import type { AuthorContext } from "./courses.types";
import { sameIds, sectionsWithNewLessons } from "./order.rules";
import { documentTreeKey, lessonFileKeys } from "./document.rules";
import { r2DeleteSteps } from "./files.service";
import { listLessonFilesOfSection, listLiveLessonSummaries, placeLessonStatement, softRemoveLessonsOfSectionStatement } from "./lessons.repository";
import { countLiveExamPool, softRemoveQuestionsOfSectionStatement } from "./questions.repository";
import {
  deleteSectionStatement,
  findSection,
  insertSectionStatement,
  listLiveSections,
  setSectionOrderStatement,
  softRemoveSectionStatement,
  updateSectionStatement,
} from "./sections.repository";
import type { SectionRow } from "./sections.repository";

/** The target of a section's course and the section there, or 404 SECTION_NOT_FOUND (also for a removed one). */
async function requireSectionTarget(options: { db: Db; actorId: string; id: string }): Promise<{ target: CourseTarget; section: SectionRow }> {
  const { db, actorId, id } = options;
  const courseId = await courseIdOf({ db, actorId, kind: "section", id });
  if (!courseId) throw sectionNotFoundError();
  const target = await editTargetOf({ db, actorId, courseId });
  const section = await findSection({ db, target: target.content, id });
  if (!section || section.removedAt !== null) throw sectionNotFoundError();
  return { target, section };
}

interface SectionConflictOrMissingOptions {
  db: Db;
  target: CourseTarget;
  id: string;
}

async function sectionConflictOrMissing(options: SectionConflictOrMissingOptions) {
  const { db, target, id } = options;
  const section = await findSection({ db, target: target.content, id });
  if (!section || section.removedAt !== null) return sectionNotFoundError();
  return versionConflictError(section.version);
}

/**
 * The statement that claims the course for a change of its section order, at the version the author saw: the live
 * course's (a draft), or the open update's (M23).
 */
function claimCourseStatement(options: { db: Db; target: CourseTarget; expectedVersion: number; now: number }) {
  const { db, target, expectedVersion, now } = options;
  const courseId = target.course.id;
  return target.update
    ? updateCourseUpdateStatement({ db, courseId, expectedVersion, changes: {}, now })
    : updateCourseStatement({ db, id: courseId, expectedVersion, changes: {}, now });
}

/** The version course-level changes are checked against: the update's while one is open. */
function courseVersionOf(target: CourseTarget) {
  return target.update ? target.update.version : target.course.version;
}

export interface CreateSectionOptions extends AuthorContext {
  input: SectionCreateInput;
}

/** Adds a section at the end of the course, or of its open update (M23). */
export async function createSection(options: CreateSectionOptions) {
  const { db, actorId, requestId, now, input } = options;
  const target = await editTargetOf({ db, actorId, courseId: input.courseId });
  const id = newId();
  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: insertSectionStatement({ db, target: target.content, id, courseId: input.courseId, title: input.title, now }) },
        {
          statement: auditEventStatement({
            db, actorId, action: "section.create", targetType: "section", targetId: id, metadata: { courseId: input.courseId }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    // A draft deleted meanwhile.
    if (isForeignKeyViolation(error)) throw courseNotFoundError();
    throw error;
  }
  return getCourseView({ db, actorId, id: input.courseId });
}

export interface UpdateSectionOptions extends AuthorContext {
  input: SectionUpdateInput;
}

export async function updateSection(options: UpdateSectionOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { id, expectedVersion, title } = input;
  const { target, section } = await requireSectionTarget({ db, actorId, id });
  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: updateSectionStatement({ db, target: target.content, id, expectedVersion, title, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "section.update", targetType: "section", targetId: id, requestId, now }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await sectionConflictOrMissing({ db, target, id });
    throw error;
  }
  return getCourseView({ db, actorId, id: section.courseId });
}

export interface RemoveSectionOptions extends AuthorContext {
  input: SectionRemoveInput;
}

interface CheckPoolWithoutSectionOptions {
  db: Db;
  target: CourseTarget;
  section: SectionRow;
}

/**
 * 409 EXAM_POOL_TOO_SMALL if a live section's exam questions are needed: the course left draft, its exam is on, and its
 * pool without them would hold fewer than 2 x questions per try. Never inside an update (M23): publish checks the pool.
 * Since M23 a course that has left draft is edited only through its update, so this no longer runs on live rows; it
 * stays as the last guard.
 */
async function checkPoolWithoutSection(options: CheckPoolWithoutSectionOptions) {
  const { db, target, section } = options;
  const course = target.course;
  if (target.update || course.status === "draft" || !course.examEnabled) return;
  const [size, inSection] = await Promise.all([
    countLiveExamPool({ db, target: LIVE_CONTENT, courseId: course.id }),
    countLiveExamPool({ db, target: LIVE_CONTENT, courseId: course.id, sectionId: section.id }),
  ]);
  const minimum = examPoolMinimum(course.examQuestionsPerTry);
  if (inSection > 0 && size - inSection < minimum) throw examPoolTooSmallError({ size, minimum });
}

/**
 * Removes a section with its lessons and questions. Inside an update (M23) the update's rows are deleted and nothing
 * else happens: publish soft-removes the live ones, and files are deleted only once nothing uses them. In a draft,
 * while nothing refers to them they are deleted, and their files are queued for deletion from R2. Once learner rows
 * point at one of its lessons (from M8), the restrict key refuses the delete and the section, its lessons and questions
 * are soft-removed instead, in one batch (decision 0016). A section whose exam questions a published or unpublished
 * course still needs for its pool is refused (checked here and inside the remove's SQL).
 */
export async function removeSection(options: RemoveSectionOptions) {
  const { db, actorId, requestId, now, afterCommit, input } = options;
  const { id, expectedVersion } = input;
  const { target, section } = await requireSectionTarget({ db, actorId, id });
  if (section.version !== expectedVersion) throw versionConflictError(section.version);
  await checkPoolWithoutSection({ db, target, section });
  const content = target.content;

  /** After a guard failed: missing, stale, or the pool shrank in between. */
  async function explain() {
    const latest = await findSection({ db, target: content, id });
    if (latest && latest.removedAt === null && latest.version === expectedVersion) await checkPoolWithoutSection({
      db,
      target,
      section: latest,
    });
    return sectionConflictOrMissing({ db, target, id });
  }

  const audit = (mode: "deleted" | "removed") => auditEventStatement({
    db, actorId, action: "section.remove", targetType: "section", targetId: id, metadata: { courseId: section.courseId, mode, ...(target.update ? { update: true } : {}) }, requestId, now,
  });

  if (target.update) {
    try {
      await runContentBatch({
        db,
        target,
        now,
        steps: [{ statement: deleteSectionStatement({ db, target: content, id, expectedVersion }), expectRows: 1 }, { statement: audit("deleted") }],
      });
    } catch (error) {
      if (isBatchGuardError(error)) throw await explain();
      throw error;
    }
    return getCourseView({ db, actorId, id: section.courseId });
  }

  const lessonFiles = await listLessonFilesOfSection({ db, target: content, sectionId: id });
  const keys = lessonFiles.flatMap(lessonFileKeys);
  const r2 = r2DeleteSteps({ db, keys, now });
  // A soft-removed lesson keeps its files (learners' history may point at them), but not the render tree of a
  // version that will never be read again (the same as removeLesson).
  const trees = r2DeleteSteps({
    db,
    keys: lessonFiles.filter((lesson) => lesson.documentBody !== null).map((lesson) => documentTreeKey({ lessonId: lesson.id, version: lesson.version })),
    now,
  });

  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: deleteSectionStatement({ db, target: content, id, expectedVersion }), expectRows: 1 },
        { statement: audit("deleted") },
        ...r2.steps,
      ],
    });
    afterCommit(r2.ids);
  } catch (error) {
    if (isBatchGuardError(error)) throw await explain();
    if (!isForeignKeyViolation(error)) throw error;
    try {
      await runContentBatch({
        db,
        target,
        now,
        steps: [
          { statement: softRemoveSectionStatement({ db, id, expectedVersion, now }), expectRows: 1 },
          { statement: softRemoveQuestionsOfSectionStatement({ db, sectionId: id, now }) },
          { statement: softRemoveLessonsOfSectionStatement({ db, sectionId: id, now }) },
          { statement: audit("removed") },
          ...trees.steps,
        ],
      });
      afterCommit(trees.ids);
    } catch (softError) {
      if (isBatchGuardError(softError)) throw await explain();
      throw softError;
    }
  }
  return getCourseView({ db, actorId, id: section.courseId });
}

export interface ReorderSectionsOptions extends AuthorContext {
  input: SectionReorderInput;
}

/**
 * Puts the course's sections in the given order. The list must be exactly the live sections, and the course
 * version must match (it covers the section order; inside an update, the update's version): otherwise 409, and the
 * author reloads.
 */
export async function reorderSections(options: ReorderSectionsOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { courseId, expectedVersion, sectionIds } = input;
  const target = await editTargetOf({ db, actorId, courseId });
  const current = courseVersionOf(target);
  if (current !== expectedVersion) throw versionConflictError(current);
  const content = target.content;

  const live = await listLiveSections({ db, target: content, courseId });
  if (!sameIds({ current: live.map((section) => section.id), proposed: sectionIds })) throw staleOrderError();

  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: claimCourseStatement({ db, target, expectedVersion, now }), expectRows: 1 },
        ...sectionIds.map((id, sortOrder) => ({ statement: setSectionOrderStatement({ db, target: content, id, courseId, sortOrder }), expectRows: 1 })),
        {
          statement: auditEventStatement({
            db, actorId, action: "section.reorder", targetType: "course", targetId: courseId, metadata: { sections: sectionIds.length }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw staleOrderError();
    throw error;
  }
  return getCourseView({ db, actorId, id: courseId });
}

export interface ArrangeOutlineOptions extends AuthorContext {
  input: SectionArrangeInput;
}

/**
 * Puts the whole outline in the given order at once (the reorder board): the sections, and the lessons inside each,
 * where a lesson may change section. The lists must hold exactly the live sections and lessons, and the course
 * version must match (inside an update, the update's version): otherwise 409, and the author reloads. Each section
 * whose lessons changed moves its version on, so a lesson reorder from an older tab is refused too. Lesson versions
 * stay (their content did not change).
 */
export async function arrangeOutline(options: ArrangeOutlineOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { courseId, expectedVersion } = input;
  const target = await editTargetOf({ db, actorId, courseId });
  const current = courseVersionOf(target);
  if (current !== expectedVersion) throw versionConflictError(current);
  const content = target.content;

  const [liveSections, liveLessons] = await Promise.all([
    listLiveSections({ db, target: content, courseId }),
    listLiveLessonSummaries({ db, target: content, courseId }),
  ]);
  const sectionIds = input.sections.map((section) => section.id);
  const lessonIds = input.sections.flatMap((section) => section.lessonIds);
  if (!sameIds({ current: liveSections.map((section) => section.id), proposed: sectionIds }) || !sameIds({
    current: liveLessons.map((lesson) => lesson.id),
    proposed: lessonIds,
  })) {
    throw staleOrderError();
  }

  const currentOutline = liveSections.map((section) => ({
    id: section.id,
    lessonIds: liveLessons.filter((lesson) => lesson.sectionId === section.id).map((lesson) => lesson.id),
  }));
  const changed = new Set(sectionsWithNewLessons({ current: currentOutline, proposed: input.sections }));
  const sameSectionOrder = liveSections.every((section, index) => section.id === sectionIds[index]);
  if (sameSectionOrder && changed.size === 0) return getCourseView({ db, actorId, id: courseId });

  const versions = new Map(liveSections.map((section) => [section.id, section.version]));
  const moved = input.sections.filter((section) => changed.has(section.id));
  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: claimCourseStatement({ db, target, expectedVersion, now }), expectRows: 1 },
        ...sectionIds.map((id, sortOrder) => ({ statement: setSectionOrderStatement({ db, target: content, id, courseId, sortOrder }), expectRows: 1 })),
        ...moved.map((section) => ({
          statement: updateSectionStatement({ db, target: content, id: section.id, expectedVersion: versions.get(section.id) ?? 0, now }),
          expectRows: 1,
        })),
        ...moved.flatMap((section) => section.lessonIds.map((id, sortOrder) => ({
          statement: placeLessonStatement({ db, target: content, id, courseId, sectionId: section.id, sortOrder }),
          expectRows: 1,
        }))),
        {
          statement: auditEventStatement({
            db, actorId, action: "outline.arrange", targetType: "course", targetId: courseId, metadata: { sections: moved.length }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw staleOrderError();
    throw error;
  }
  return getCourseView({ db, actorId, id: courseId });
}

import type {
  SectionArrangeInput,
  SectionCreateInput,
  SectionRemoveInput,
  SectionReorderInput,
  SectionUpdateInput,
} from "#shared/contracts/section";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import { examPoolMinimum } from "#shared/questions";
import { courseNotFoundError, examPoolTooSmallError, sectionNotFoundError, staleOrderError, versionConflictError } from "./courses.errors";
import { findCourse, updateCourseStatement } from "./courses.repository";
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

/** A live section, or 404 SECTION_NOT_FOUND (also for a removed one). */
async function requireLiveSection(db: Db, id: string): Promise<SectionRow> {
  const section = await findSection({ db, id });
  if (!section || section.removedAt !== null) throw sectionNotFoundError();
  return section;
}

async function sectionConflictOrMissing(db: Db, id: string) {
  const section = await findSection({ db, id });
  if (!section || section.removedAt !== null) return sectionNotFoundError();
  return versionConflictError(section.version);
}

export interface CreateSectionOptions extends AuthorContext {
  input: SectionCreateInput;
}

/** Adds a section at the end of the course. A missing course is refused by the foreign key. */
export async function createSection(options: CreateSectionOptions) {
  const { db, actorId, requestId, now, input } = options;
  const id = newId();
  try {
    await runBatch({
      db,
      steps: [
        { statement: insertSectionStatement({ db, id, courseId: input.courseId, title: input.title, now }) },
        {
          statement: auditEventStatement({
            db, actorId, action: "section.create", targetType: "section", targetId: id, metadata: { courseId: input.courseId }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw courseNotFoundError();
    throw error;
  }
  return getCourseView({ db, id: input.courseId });
}

export interface UpdateSectionOptions extends AuthorContext {
  input: SectionUpdateInput;
}

export async function updateSection(options: UpdateSectionOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { id, expectedVersion, title } = input;
  const section = await requireLiveSection(db, id);
  try {
    await runBatch({
      db,
      steps: [
        { statement: updateSectionStatement({ db, id, expectedVersion, title, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "section.update", targetType: "section", targetId: id, requestId, now }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await sectionConflictOrMissing(db, id);
    throw error;
  }
  return getCourseView({ db, id: section.courseId });
}

export interface RemoveSectionOptions extends AuthorContext {
  input: SectionRemoveInput;
}

/**
 * 409 EXAM_POOL_TOO_SMALL if the section's exam questions are needed: the course left draft, its exam is on, and its
 * pool without them would hold fewer than 2 x questions per try.
 */
async function checkPoolWithoutSection(db: Db, section: SectionRow) {
  const course = await findCourse({ db, id: section.courseId });
  if (!course || course.status === "draft" || !course.examEnabled) return;
  const [size, inSection] = await Promise.all([
    countLiveExamPool({ db, courseId: course.id }),
    countLiveExamPool({ db, courseId: course.id, sectionId: section.id }),
  ]);
  const minimum = examPoolMinimum(course.examQuestionsPerTry);
  if (inSection > 0 && size - inSection < minimum) throw examPoolTooSmallError({ size, minimum });
}

/**
 * Removes a section with its lessons and questions. While nothing refers to them they are deleted, and their files
 * are queued for deletion from R2. Once learner rows point at one of its lessons (from M8), the restrict key
 * refuses the delete and the section, its lessons and questions are soft-removed instead, in one batch (decision
 * 0016). A section whose exam questions a published or unpublished course still needs for its pool is refused
 * (checked here and inside the remove's SQL).
 */
export async function removeSection(options: RemoveSectionOptions) {
  const { db, actorId, requestId, now, afterCommit, input } = options;
  const { id, expectedVersion } = input;
  const section = await requireLiveSection(db, id);
  if (section.version !== expectedVersion) throw versionConflictError(section.version);
  await checkPoolWithoutSection(db, section);

  /** After a guard failed: missing, stale, or the pool shrank in between. */
  async function explain() {
    const latest = await findSection({ db, id });
    if (latest && latest.removedAt === null && latest.version === expectedVersion) await checkPoolWithoutSection(db, latest);
    return sectionConflictOrMissing(db, id);
  }

  const lessonFiles = await listLessonFilesOfSection({ db, sectionId: id });
  const keys = lessonFiles.flatMap(lessonFileKeys);
  const r2 = r2DeleteSteps({ db, keys, now });
  // A soft-removed lesson keeps its files (learners' history may point at them), but not the render tree of a
  // version that will never be read again (the same as removeLesson).
  const trees = r2DeleteSteps({
    db,
    keys: lessonFiles.filter((lesson) => lesson.documentBody !== null).map((lesson) => documentTreeKey({ lessonId: lesson.id, version: lesson.version })),
    now,
  });
  const audit = (mode: "deleted" | "removed") => auditEventStatement({
    db, actorId, action: "section.remove", targetType: "section", targetId: id, metadata: { courseId: section.courseId, mode }, requestId, now,
  });

  try {
    await runBatch({
      db,
      steps: [
        { statement: deleteSectionStatement({ db, id, expectedVersion }), expectRows: 1 },
        { statement: audit("deleted") },
        ...r2.steps,
      ],
    });
    afterCommit(r2.ids);
  } catch (error) {
    if (isBatchGuardError(error)) throw await explain();
    if (!isForeignKeyViolation(error)) throw error;
    try {
      await runBatch({
        db,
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
  return getCourseView({ db, id: section.courseId });
}

export interface ReorderSectionsOptions extends AuthorContext {
  input: SectionReorderInput;
}

/**
 * Puts the course's sections in the given order. The list must be exactly the live sections, and the course
 * version must match (it covers the section order): otherwise 409, and the author reloads.
 */
export async function reorderSections(options: ReorderSectionsOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { courseId, expectedVersion, sectionIds } = input;
  const course = await findCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  if (course.version !== expectedVersion) throw versionConflictError(course.version);

  const live = await listLiveSections({ db, courseId });
  if (!sameIds(live.map((section) => section.id), sectionIds)) throw staleOrderError();

  try {
    await runBatch({
      db,
      steps: [
        { statement: updateCourseStatement({ db, id: courseId, expectedVersion, changes: {}, now }), expectRows: 1 },
        ...sectionIds.map((id, sortOrder) => ({ statement: setSectionOrderStatement({ db, id, courseId, sortOrder }), expectRows: 1 })),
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
  return getCourseView({ db, id: courseId });
}

export interface ArrangeOutlineOptions extends AuthorContext {
  input: SectionArrangeInput;
}

/**
 * Puts the whole outline in the given order at once (the reorder board): the sections, and the lessons inside each,
 * where a lesson may change section. The lists must hold exactly the live sections and lessons, and the course
 * version must match: otherwise 409, and the author reloads. Each section whose lessons changed moves its version on,
 * so a lesson reorder from an older tab is refused too. Lesson versions stay (their content did not change).
 */
export async function arrangeOutline(options: ArrangeOutlineOptions) {
  const { db, actorId, requestId, now, input } = options;
  const { courseId, expectedVersion } = input;
  const course = await findCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  if (course.version !== expectedVersion) throw versionConflictError(course.version);

  const [liveSections, liveLessons] = await Promise.all([listLiveSections({ db, courseId }), listLiveLessonSummaries({ db, courseId })]);
  const sectionIds = input.sections.map((section) => section.id);
  const lessonIds = input.sections.flatMap((section) => section.lessonIds);
  if (!sameIds(liveSections.map((section) => section.id), sectionIds) || !sameIds(liveLessons.map((lesson) => lesson.id), lessonIds)) {
    throw staleOrderError();
  }

  const current = liveSections.map((section) => ({
    id: section.id,
    lessonIds: liveLessons.filter((lesson) => lesson.sectionId === section.id).map((lesson) => lesson.id),
  }));
  const changed = new Set(sectionsWithNewLessons(current, input.sections));
  const sameSectionOrder = liveSections.every((section, index) => section.id === sectionIds[index]);
  if (sameSectionOrder && changed.size === 0) return getCourseView({ db, id: courseId });

  const versions = new Map(liveSections.map((section) => [section.id, section.version]));
  const moved = input.sections.filter((section) => changed.has(section.id));
  try {
    await runBatch({
      db,
      steps: [
        { statement: updateCourseStatement({ db, id: courseId, expectedVersion, changes: {}, now }), expectRows: 1 },
        ...sectionIds.map((id, sortOrder) => ({ statement: setSectionOrderStatement({ db, id, courseId, sortOrder }), expectRows: 1 })),
        ...moved.map((section) => ({
          statement: updateSectionStatement({ db, id: section.id, expectedVersion: versions.get(section.id) ?? 0, now }),
          expectRows: 1,
        })),
        ...moved.flatMap((section) => section.lessonIds.map((id, sortOrder) => ({
          statement: placeLessonStatement({ db, id, courseId, sectionId: section.id, sortOrder }),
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
  return getCourseView({ db, id: courseId });
}

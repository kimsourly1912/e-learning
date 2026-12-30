import type { AdminCategoryItem, CategoryView } from "#shared/contracts/category";
import type { CourseSummaryView, CourseView, SectionView } from "#shared/contracts/course";
import type { LessonExportDocumentView, LessonView } from "#shared/contracts/lesson";
import type { QuestionView } from "#shared/contracts/question";
import type { PublishProblem } from "#shared/courses";
import { LESSON_FORMAT, minutesFromSeconds, writeLessonFile } from "#shared/documents/lesson-file";
import { examPoolMinimum } from "#shared/questions";
import type { CategoryCountRow, CategoryRow } from "./categories.repository";
import { editedOnSite } from "./course-update.rules";
import type { CourseUpdateRow, listUpdateVersions } from "./course-updates.repository";
import type { CourseRow, listCoursePageRows } from "./courses.repository";
import { fileUrl } from "./files.rules";
import type { LessonRow, LessonSummaryRow } from "./lessons.repository";
import type { QuestionRow } from "./questions.repository";
import { decodeQuestion } from "./questions.rules";
import type { SectionRow } from "./sections.repository";

// What leaves the server about course content. R2 keys become Worker URLs; nothing else is renamed.

export function toCategoryView(row: CategoryRow): CategoryView {
  return { id: row.id, name: row.name, slug: row.slug, sortOrder: row.sortOrder, version: row.version };
}

export function toAdminCategoryItem(row: CategoryCountRow): AdminCategoryItem {
  return { ...toCategoryView(row), courseCount: row.courseCount };
}

export function toCourseSummaryView(options: { row: CourseRow; hasUpdate: boolean }): CourseSummaryView {
  const { row, hasUpdate } = options;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    categoryId: row.categoryId,
    coverUrl: row.coverKey ? fileUrl(row.coverKey) : null,
    version: row.version,
    updatedAt: row.updatedAt,
    hasUpdate,
    takenDown: row.takenDownAt !== null,
    archived: row.archivedAt !== null,
  };
}

export interface CourseListItemParts {
  row: Awaited<ReturnType<typeof listCoursePageRows>>[number];
  /** The course's open update. */
  update: Awaited<ReturnType<typeof listUpdateVersions>>[number] | null;
}

/**
 * One course as an API key sees it (decision 0073): which course it is and what a replace must send, never its content.
 * With an open update, the title, version and updateId are the update's.
 */
export function toCourseListItem(parts: CourseListItemParts) {
  const { row, update } = parts;
  return {
    courseId: row.id,
    title: update ? update.title : row.title,
    status: row.status,
    version: update ? update.version : row.version,
    updateId: update ? update.id : null,
    editedOnSite: editedOnSite({ status: row.status, version: row.version, fileVersion: row.fileVersion, update }),
    archived: row.archivedAt !== null,
    createdAt: row.createdAt,
  };
}

export interface CourseViewParts {
  /** The course as shown: the live row, or (M23) the live row with its open update's details and version. */
  course: CourseRow;
  /** The live course's own version. */
  liveVersion: number;
  update: CourseUpdateRow | null;
  /** Live sections in order. */
  sections: SectionRow[];
  /** Live lessons of the course in order. */
  lessons: LessonSummaryRow[];
  /** Live questions per quiz lesson id. */
  questionCounts: ReadonlyMap<string, number>;
  examPoolSize: number;
  publishProblems: PublishProblem[];
}

export function toCourseView(parts: CourseViewParts): CourseView {
  const { course, liveVersion, update, sections, lessons, questionCounts, examPoolSize, publishProblems } = parts;
  const sectionViews: SectionView[] = sections.map((section) => ({
    id: section.id,
    title: section.title,
    version: section.version,
    lessons: lessons
      .filter((lesson) => lesson.sectionId === section.id)
      .map((lesson) => ({
        id: lesson.id,
        type: lesson.type,
        title: lesson.title,
        durationSeconds: lesson.durationSeconds,
        hasPdf: lesson.pdfKey !== null,
        questionCount: questionCounts.get(lesson.id) ?? 0,
        version: lesson.version,
      })),
  }));
  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    summary: course.summary,
    description: course.description,
    categoryId: course.categoryId,
    accessType: course.accessType,
    status: course.status,
    coverUrl: course.coverKey ? fileUrl(course.coverKey) : null,
    examEnabled: course.examEnabled,
    examQuestionsPerTry: course.examQuestionsPerTry,
    examPoolSize,
    examPoolMinimum: examPoolMinimum(course.examQuestionsPerTry),
    publishProblems,
    publishedAt: course.publishedAt,
    version: course.version,
    liveVersion,
    update: update ? toCourseUpdateInfo(update) : null,
    // The table check holds the reason to the time.
    takenDown: course.takenDownAt === null ? null : { at: course.takenDownAt, reason: course.takedownReason ?? "" },
    archivedAt: course.archivedAt,
    sections: sectionViews,
  };
}

export function toLessonView(row: LessonRow): LessonView {
  return {
    id: row.id,
    courseId: row.courseId,
    sectionId: row.sectionId,
    type: row.type,
    title: row.title,
    slug: row.slug,
    description: row.description,
    durationSeconds: row.durationSeconds,
    video: row.videoSource && row.videoRef ? { source: row.videoSource, ref: row.videoRef } : null,
    documentBody: row.documentBody,
    pdfUrl: row.pdfKey ? fileUrl(row.pdfKey) : null,
    version: row.version,
  };
}

/** A document lesson as a lesson file (M18): the front matter of the row and its stored body. Author only. */
export function toLessonFile(row: LessonRow): LessonExportDocumentView {
  const text = writeLessonFile({
    frontMatter: {
      title: row.title,
      description: row.description,
      minutes: minutesFromSeconds(row.durationSeconds),
      version: row.version,
    },
    body: row.documentBody ?? "",
  });
  return { format: LESSON_FORMAT, fileName: `${row.slug}.md`, text, version: row.version };
}

/** Author only: the question with its correct answers, in the editor's shape. */
export function toQuestionView(row: QuestionRow): QuestionView {
  return {
    id: row.id,
    pool: row.pool,
    lessonId: row.lessonId,
    sectionId: row.sectionId,
    question: decodeQuestion(row),
    version: row.version,
  };
}

/** An open update's id and versions (M23). */
export function toCourseUpdateInfo(update: CourseUpdateRow) {
  return { id: update.id, version: update.version, baseVersion: update.baseVersion, createdAt: update.createdAt, updatedAt: update.updatedAt };
}

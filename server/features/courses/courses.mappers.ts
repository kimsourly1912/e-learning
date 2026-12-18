import type { CategoryView } from "#shared/contracts/category";
import type { CourseSummaryView, CourseView, SectionView } from "#shared/contracts/course";
import type { LessonExportDocumentView, LessonView } from "#shared/contracts/lesson";
import type { QuestionView } from "#shared/contracts/question";
import type { PublishProblem } from "#shared/courses";
import { LESSON_FORMAT, minutesFromSeconds, writeLessonFile } from "#shared/documents/lesson-file";
import { examPoolMinimum } from "#shared/questions";
import type { CategoryRow } from "./categories.repository";
import type { CourseRow } from "./courses.repository";
import { fileUrl } from "./files.rules";
import type { LessonRow, LessonSummaryRow } from "./lessons.repository";
import { isSlugLocked } from "./publish.rules";
import type { QuestionRow } from "./questions.repository";
import { decodeQuestion } from "./questions.rules";
import type { SectionRow } from "./sections.repository";

// What leaves the server about course content. R2 keys become Worker URLs; nothing else is renamed.

export function toCategoryView(row: CategoryRow): CategoryView {
  return { id: row.id, name: row.name, slug: row.slug, sortOrder: row.sortOrder, version: row.version };
}

export function toCourseSummaryView(row: CourseRow): CourseSummaryView {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    categoryId: row.categoryId,
    coverUrl: row.coverKey ? fileUrl(row.coverKey) : null,
    version: row.version,
    updatedAt: row.updatedAt,
  };
}

export interface CourseViewParts {
  course: CourseRow;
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
  const { course, sections, lessons, questionCounts, examPoolSize, publishProblems } = parts;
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
    examQuestionsPerTry: course.examQuestionsPerTry,
    examPoolSize,
    examPoolMinimum: examPoolMinimum(course.examQuestionsPerTry),
    publishProblems,
    publishedAt: course.publishedAt,
    slugLocked: isSlugLocked(course),
    version: course.version,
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
    slugLocked: row.slugLockedAt !== null,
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
      slug: row.slug,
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

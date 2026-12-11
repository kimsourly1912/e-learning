import type { CategoryView } from "#shared/contracts/category";
import type { CourseSummaryView, CourseView, SectionView } from "#shared/contracts/course";
import type { LessonView } from "#shared/contracts/lesson";
import type { CategoryRow } from "./categories.repository";
import type { CourseRow } from "./courses.repository";
import { fileUrl } from "./files.rules";
import type { LessonRow, LessonSummaryRow } from "./lessons.repository";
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
}

export function toCourseView(parts: CourseViewParts): CourseView {
  const { course, sections, lessons } = parts;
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
    durationSeconds: row.durationSeconds,
    video: row.videoSource && row.videoRef ? { source: row.videoSource, ref: row.videoRef } : null,
    documentBody: row.documentBody === null ? null : (JSON.parse(row.documentBody) as unknown),
    pdfUrl: row.pdfKey ? fileUrl(row.pdfKey) : null,
    version: row.version,
  };
}

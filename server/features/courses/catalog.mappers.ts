import type { CatalogCategoryView, CatalogCourseView } from "#shared/contracts/catalog";
import type { PublicCourseView } from "#shared/contracts/course";
import type { PublicCourseRow, PublishedCourseRow } from "./catalog.repository";
import { lessonNeedsAccount } from "./catalog.rules";
import type { buildOutline } from "./catalog.rules";
import { fileUrl } from "./files.rules";

// What leaves the server on public pages. Listed fields only: no ids of courses or sections, no versions, no
// status, no files but the cover, and nothing about questions or the exam.

export function toCatalogCategoryView(row: { name: string; slug: string }): CatalogCategoryView {
  return { name: row.name, slug: row.slug };
}

export interface CatalogCourseParts {
  course: PublishedCourseRow;
  lessonCount: number;
  estimatedSeconds: number;
}

export function toCatalogCourseView(parts: CatalogCourseParts): CatalogCourseView {
  const { course, lessonCount, estimatedSeconds } = parts;
  return {
    slug: course.slug,
    title: course.title,
    summary: course.summary,
    coverUrl: course.coverKey ? fileUrl(course.coverKey) : null,
    category: { name: course.categoryName, slug: course.categorySlug },
    lessonCount,
    estimatedSeconds,
  };
}

export interface PublicCourseParts {
  course: PublicCourseRow;
  outline: ReturnType<typeof buildOutline>;
}

export function toPublicCourseView(parts: PublicCourseParts): PublicCourseView {
  const { course, outline } = parts;
  return {
    slug: course.slug,
    title: course.title,
    summary: course.summary,
    description: course.description,
    coverUrl: course.coverKey ? fileUrl(course.coverKey) : null,
    category: { name: course.categoryName, slug: course.categorySlug },
    lessonCount: outline.lessonCount,
    estimatedSeconds: outline.estimatedSeconds,
    firstLessonId: outline.firstLessonId,
    sections: outline.sections.map((section) => ({
      title: section.title,
      lessons: section.lessons.map((lesson) => ({
        id: lesson.id,
        type: lesson.type,
        title: lesson.title,
        durationSeconds: lesson.durationSeconds,
        needsAccount: lessonNeedsAccount(lesson.type),
      })),
    })),
  };
}

import type { CatalogCategoryView, CatalogCourseView } from "#shared/contracts/catalog";
import type { PublicCourseView } from "#shared/contracts/course";
import type { PublicLessonPageView } from "#shared/contracts/lesson";
import type { DocumentTree } from "#shared/documents";
import { lessonHref, publicLessonPath } from "#shared/utils/lesson-pages";
import type { PublicCourseRow, PublishedCourseRow } from "./catalog.repository";
import { lessonNeedsAccount } from "./catalog.rules";
import type { buildOutline } from "./catalog.rules";
import { documentSnippet } from "./document.rules";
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
  outline: Outline;
}

type Outline = ReturnType<typeof buildOutline>;

function toPublicSections(courseSlug: string, outline: Outline) {
  return outline.sections.map((section) => ({
    title: section.title,
    lessons: section.lessons.map((lesson) => ({
      id: lesson.id,
      slug: lesson.slug,
      type: lesson.type,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      needsAccount: lessonNeedsAccount(lesson.type),
      href: lessonHref({ courseSlug, coursePublished: true, lesson }),
    })),
  }));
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
    sections: toPublicSections(course.slug, outline),
  };
}

export interface PublicLessonPageParts {
  course: PublicCourseRow;
  outline: Outline;
  lesson: { id: string; slug: string; title: string; durationSeconds: number; description: string; hasPdf: boolean };
  document: DocumentTree;
}

/** A document lesson's public page: the same for everyone, nothing about the caller. */
export function toPublicLessonPageView(parts: PublicLessonPageParts): PublicLessonPageView {
  const { course, outline, lesson, document } = parts;
  const sections = toPublicSections(course.slug, outline);
  const flat = sections.flatMap((section) => section.lessons);
  const index = flat.findIndex((item) => item.id === lesson.id);
  const neighbour = (item: (typeof flat)[number] | undefined) => (item ? { title: item.title, type: item.type, href: item.href } : null);
  return {
    course: { slug: course.slug, title: course.title, coverUrl: course.coverKey ? fileUrl(course.coverKey) : null },
    lesson: {
      id: lesson.id,
      slug: lesson.slug,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      description: lesson.description.trim() || documentSnippet(document),
      hasPdf: lesson.hasPdf,
      document,
    },
    canonicalPath: publicLessonPath({ courseSlug: course.slug, lessonSlug: lesson.slug }),
    sections,
    lessonCount: outline.lessonCount,
    previous: neighbour(index > 0 ? flat[index - 1] : undefined),
    next: neighbour(flat[index + 1]),
  };
}

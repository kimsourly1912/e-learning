import type { CatalogCategoryView, CatalogCourseView } from "#shared/contracts/catalog";
import type { PublicCourseView } from "#shared/contracts/course";
import type { LessonVideo, PublicLessonPageView } from "#shared/contracts/lesson";
import type { LessonType } from "#shared/courses";
import type { DocumentTree } from "#shared/documents";
import { lessonHref, publicLessonPath } from "#shared/utils/lesson-pages";
import type { PublicCourseRow, PublishedCourseRow } from "./catalog.repository";
import { lessonNeedsAccount } from "./catalog.rules";
import type { buildOutline } from "./catalog.rules";
import { documentSnippet } from "./document.rules";
import { fileUrl } from "./files.rules";

// What leaves the server on public pages. Listed fields only: course and lesson ids (they are the addresses, decision
// 0054) but no section ids, no versions, no status, no files but the cover, and nothing about questions or the exam.

export function toCatalogCategoryView(row: { name: string; slug: string }): CatalogCategoryView {
  return { name: row.name, slug: row.slug };
}

export interface CatalogCourseParts {
  course: PublishedCourseRow;
  authorName: string | null;
  lessonCount: number;
  estimatedSeconds: number;
}

export function toCatalogCourseView(parts: CatalogCourseParts): CatalogCourseView {
  const { course, authorName, lessonCount, estimatedSeconds } = parts;
  return {
    id: course.id,
    title: course.title,
    summary: course.summary,
    coverUrl: course.coverKey ? fileUrl(course.coverKey) : null,
    category: { name: course.categoryName, slug: course.categorySlug },
    authorName,
    lessonCount,
    estimatedSeconds,
  };
}

export interface PublicCourseParts {
  course: PublicCourseRow;
  authorName: string | null;
  outline: Outline;
}

type Outline = ReturnType<typeof buildOutline>;

interface ToPublicSectionsOptions {
  courseId: string;
  outline: Outline;
}

function toPublicSections(options: ToPublicSectionsOptions) {
  const { courseId, outline } = options;
  return outline.sections.map((section) => ({
    title: section.title,
    lessons: section.lessons.map((lesson) => ({
      id: lesson.id,
      type: lesson.type,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      needsAccount: lessonNeedsAccount(lesson.type),
      href: lessonHref({ courseId, coursePublished: true, lesson }),
    })),
  }));
}

export function toPublicCourseView(parts: PublicCourseParts): PublicCourseView {
  const { course, authorName, outline } = parts;
  return {
    id: course.id,
    title: course.title,
    summary: course.summary,
    description: course.description,
    coverUrl: course.coverKey ? fileUrl(course.coverKey) : null,
    category: { name: course.categoryName, slug: course.categorySlug },
    authorName,
    lessonCount: outline.lessonCount,
    estimatedSeconds: outline.estimatedSeconds,
    firstLessonId: outline.firstLessonId,
    examEnabled: course.examEnabled,
    sections: toPublicSections({ courseId: course.id, outline }),
  };
}

export interface PublicLessonPageParts {
  course: PublicCourseRow;
  outline: Outline;
  lesson: { id: string; type: LessonType; title: string; durationSeconds: number; description: string; hasPdf: boolean; video: LessonVideo | null };
  /** A document lesson's tree; null for a video or quiz. */
  document: DocumentTree | null;
}

/** A lesson's public page: the same for everyone, nothing about the caller and nothing about a quiz's questions. */
export function toPublicLessonPageView(parts: PublicLessonPageParts): PublicLessonPageView {
  const { course, outline, lesson, document } = parts;
  const sections = toPublicSections({ courseId: course.id, outline });
  const flat = sections.flatMap((section) => section.lessons);
  const index = flat.findIndex((item) => item.id === lesson.id);
  const neighbour = (item: (typeof flat)[number] | undefined) => (item ? { title: item.title, type: item.type, href: item.href } : null);
  return {
    course: { id: course.id, title: course.title, coverUrl: course.coverKey ? fileUrl(course.coverKey) : null, examEnabled: course.examEnabled },
    lesson: {
      id: lesson.id,
      type: lesson.type,
      title: lesson.title,
      durationSeconds: lesson.durationSeconds,
      description: lesson.description.trim() || (document ? documentSnippet({ tree: document }) : ""),
      hasPdf: lesson.hasPdf,
      video: lesson.video,
      document,
    },
    canonicalPath: publicLessonPath({ courseId: course.id, lessonId: lesson.id }),
    sections,
    lessonCount: outline.lessonCount,
    previous: neighbour(index > 0 ? flat[index - 1] : undefined),
    next: neighbour(flat[index + 1]),
  };
}

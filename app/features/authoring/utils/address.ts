import { courseHref, lessonHref } from "#shared/utils/lesson-pages";
import type { LessonType } from "#shared/courses";

// What the Address box on course and lesson settings shows (decision 0054, owner's answer Dec 18, M20 part B). The
// address is built from ids only. Public pages answer 404 until the course is published, so the box says so and
// leaves Open off, except for a video or quiz lesson: its player address works for the author on a draft.

export interface AddressInfo {
  path: string;
  /** The course is published, so the address works for everyone. */
  live: boolean;
  canOpen: boolean;
}

export function courseAddress(options: { courseId: string; published: boolean }): AddressInfo {
  const { courseId, published } = options;
  return { path: courseHref(courseId), live: published, canOpen: published };
}

export interface LessonAddressOptions {
  courseId: string;
  published: boolean;
  lesson: { id: string; type: LessonType };
}

export function lessonAddress(options: LessonAddressOptions): AddressInfo {
  const { courseId, published, lesson } = options;
  return {
    path: lessonHref({ courseId, coursePublished: published, lesson }),
    live: published,
    canOpen: published || lesson.type !== "document",
  };
}

import type { LessonType } from "#shared/courses";

/** The icon for each lesson type, in the outline and on the lesson editor. */
export const LESSON_TYPE_ICONS: Record<LessonType, string> = {
  video: "i-lucide-video",
  document: "i-lucide-file-text",
  quiz: "i-lucide-list-checks",
};

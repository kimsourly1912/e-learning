import type { LessonType } from "#shared/courses";

// Pure rules for the public course page (plan M6). Which lessons are visible is decided in SQL
// (catalog.repository.ts), so the catalog's counts and the outline agree; these rules shape what is left.

/** Documents and quizzes need an account; videos are open to visitors (spec "Visitors and sign-up"). */
export function lessonNeedsAccount(type: LessonType) {
  return type !== "video";
}

export interface OutlineLesson {
  id: string;
  type: LessonType;
  title: string;
  durationSeconds: number;
  sectionId: string;
  sectionTitle: string;
}

export interface OutlineSection {
  title: string;
  lessons: OutlineLesson[];
}

/**
 * Groups visible lessons (already in outline order) into their sections. A section shows only if it has a visible
 * lesson, so an empty section never appears. The first lesson is where "Start learning free" goes; none means the
 * course has no lessons yet (decided 2026-12-11).
 */
export function buildOutline(lessons: readonly OutlineLesson[]) {
  const sections: OutlineSection[] = [];
  const bySection = new Map<string, OutlineSection>();
  for (const lesson of lessons) {
    let section = bySection.get(lesson.sectionId);
    if (!section) {
      section = { title: lesson.sectionTitle, lessons: [] };
      bySection.set(lesson.sectionId, section);
      sections.push(section);
    }
    section.lessons.push(lesson);
  }
  return {
    sections,
    lessonCount: lessons.length,
    estimatedSeconds: lessons.reduce((total, lesson) => total + lesson.durationSeconds, 0),
    firstLessonId: lessons[0]?.id ?? null,
  };
}

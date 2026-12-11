import type { PublishProblem } from "#shared/courses";
import { examPoolMinimum } from "#shared/questions";

// Pure rules for publishing a course. The service checks these first for a clear message; the publish statement
// checks the same rules again inside its SQL (coursePublishableSql), so nothing can change in between.

export type CourseStatus = "draft" | "published" | "unpublished";

export interface PublishFacts {
  categoryId: string | null;
  liveLessons: number;
  quizLessonsWithoutQuestions: number;
  examPoolSize: number;
  examQuestionsPerTry: number;
}

/** Every reason the course can't be published yet, in a fixed order. Empty means it can be. */
export function publishProblems(facts: PublishFacts): PublishProblem[] {
  const problems: PublishProblem[] = [];
  if (facts.categoryId === null) problems.push("CATEGORY_MISSING");
  if (facts.liveLessons === 0) problems.push("NO_LESSONS");
  if (facts.quizLessonsWithoutQuestions > 0) problems.push("QUIZ_WITHOUT_QUESTIONS");
  if (facts.examPoolSize < examPoolMinimum(facts.examQuestionsPerTry)) problems.push("EXAM_POOL_TOO_SMALL");
  return problems;
}

/** draft -> published <-> unpublished. Never back to draft: learners may have started the course (data model). */
export function canPublish(status: CourseStatus) {
  return status === "draft" || status === "unpublished";
}

export function canUnpublish(status: CourseStatus) {
  return status === "published";
}

/**
 * The slug is locked once the course was first published, also after an unpublish (decision 0020): old links and
 * search results keep working. To allow slug changes again, return false here and drop the courses_slug_locked
 * trigger (steps in decision 0020).
 */
export function isSlugLocked(course: { publishedAt: number | null }) {
  return course.publishedAt !== null;
}

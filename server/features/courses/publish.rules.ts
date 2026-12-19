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
  /** The exam switch (M21): with the exam off, the pool needs no minimum. */
  examEnabled: boolean;
}

/** Every reason the course can't be published yet, in a fixed order. Empty means it can be. */
export function publishProblems(facts: PublishFacts): PublishProblem[] {
  const problems: PublishProblem[] = [];
  if (facts.categoryId === null) problems.push("CATEGORY_MISSING");
  if (facts.liveLessons === 0) problems.push("NO_LESSONS");
  if (facts.quizLessonsWithoutQuestions > 0) problems.push("QUIZ_WITHOUT_QUESTIONS");
  if (facts.examEnabled && facts.examPoolSize < examPoolMinimum(facts.examQuestionsPerTry)) problems.push("EXAM_POOL_TOO_SMALL");
  return problems;
}

/** draft -> published <-> unpublished. Never back to draft: learners may have started the course (data model). */
export function canPublish(status: CourseStatus) {
  return status === "draft" || status === "unpublished";
}

export function canUnpublish(status: CourseStatus) {
  return status === "published";
}

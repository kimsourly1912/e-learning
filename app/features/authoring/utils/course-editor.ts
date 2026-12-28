import type { CourseView } from "#shared/contracts/course";
import { PUBLISH_PROBLEMS } from "#shared/courses";
import type { PublishProblem } from "#shared/courses";
import { authoringErrorMessage } from "~/features/authoring/utils/messages";

// What the course editor works out from the course it shows. The server decides every rule again.

export interface PublishCheck {
  problem: PublishProblem;
  done: boolean;
}

/** Every publish check, done or not, in a fixed order. The pool check is left out while the exam is off (M21). */
export function listPublishChecks(course: CourseView): PublishCheck[] {
  return PUBLISH_PROBLEMS
    .filter((problem) => problem !== "EXAM_POOL_TOO_SMALL" || course.examEnabled)
    .map((problem) => ({ problem, done: !course.publishProblems.includes(problem) }));
}

/** A draft or an unpublished course shows the publish checklist, unless it is archived. A live course has nothing to publish, and an open update
 * is published from its banner. */
export function needsPublishing(course: CourseView) {
  return course.status !== "published" && !course.update && !course.archivedAt;
}

/** An archived course can't be edited (decision 0086), nor one that has left draft with no open update: it shows what is
 * live, with Start update. */
export function isReadOnly(course: CourseView) {
  return !!course.archivedAt || (course.status !== "draft" && course.update === null);
}

interface DeleteRefusalOptions {
  course: CourseView;
  /** Null while it isn't known. */
  hasLearners: boolean | null;
}

/** Why the server would refuse to delete this course now, or null when it wouldn't (decision 0086). */
export function deleteRefusal(options: DeleteRefusalOptions) {
  const { course, hasLearners } = options;
  if (course.takenDown) return "The admin took this course down, so it can't be deleted until they restore it.";
  if (course.status === "draft") return null;
  if (hasLearners) return course.archivedAt ? authoringErrorMessage("COURSE_HAS_LEARNERS") : "Learners have used this course, so it can't be deleted. You can archive it.";
  return course.archivedAt ? null : "Archive the course first. You can then delete it if no learner has started it.";
}

/**
 * The lesson "Preview as learner" opens: the first one a learner would see (a quiz with no question is hidden from
 * them). Null when there is none. The preview saves nothing and earns nothing (owner's decision, Dec 11, M8).
 */
export function findPreviewLessonId(course: CourseView) {
  return course.sections
    .flatMap((section) => section.lessons)
    .find((lesson) => lesson.type !== "quiz" || lesson.questionCount > 0)?.id ?? null;
}

/** "2 sections · 7 lessons". */
export function outlineLine(course: CourseView) {
  const sections = course.sections.length;
  const lessons = course.sections.reduce((sum, section) => sum + section.lessons.length, 0);
  return `${sections} ${sections === 1 ? "section" : "sections"} · ${lessons} ${lessons === 1 ? "lesson" : "lessons"}`;
}

/** How full the exam pool is, for its bar: 100 once it reaches the minimum. */
export function examPoolPercent(course: CourseView) {
  if (course.examPoolMinimum === 0) return 100;
  return Math.min(100, Math.round((course.examPoolSize / course.examPoolMinimum) * 100));
}

import { listVisibleLessonIds } from "#server/features/courses";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { completeCourseStatement, findCourseProgress, listCompletedLessons } from "./progress.repository";
import { mayRecordProgress } from "./progress.rules";
import type { CourseStatus } from "./progress.rules";

// The progress feature's side of the final exam (plan M10), used by the exams feature through index.ts: whether a
// learner may open a course's exam, how many visible lessons are left before it unlocks, and the course's finish.

export interface CourseStanding {
  /** The learner may study this course: it is published, or unpublished and they started it. */
  mayStudy: boolean;
  started: boolean;
  /** Visible lessons not done yet. */
  lessonsLeft: number;
  /** Every visible lesson is done, and there is at least one (an empty course can't be finished, owner's rule). */
  examUnlocked: boolean;
  lessonCount: number;
  completedAt: number | null;
}

/**
 * A learner's standing in a course. Done lessons count however they were done, carried-over videos too (owner's
 * decision, Dec 11, M8: the exam score is the real gate). Removed lessons and empty quizzes are not counted.
 */
export async function getCourseStanding(options: { db: Db; userId: string; course: { id: string; status: CourseStatus } }): Promise<CourseStanding> {
  const { db, userId, course } = options;
  const [progress, lessonIdsByCourse, completedRows] = await Promise.all([
    findCourseProgress({ db, userId, courseId: course.id }),
    listVisibleLessonIds({ db, courseIds: [course.id] }),
    listCompletedLessons({ db, userId, courseId: course.id }),
  ]);
  const lessonIds = lessonIdsByCourse.get(course.id) ?? [];
  const done = new Set(completedRows.map((row) => row.lessonId));
  const left = lessonIds.filter((id) => !done.has(id)).length;
  const started = progress !== undefined;
  return {
    mayStudy: mayRecordProgress({ courseStatus: course.status, started }),
    started,
    lessonsLeft: left,
    examUnlocked: lessonIds.length > 0 && left === 0,
    lessonCount: lessonIds.length,
    completedAt: progress?.completedAt ?? null,
  };
}

/** The statement that finishes the course, for the batch that issues the certificate. Keeps an earlier finish. */
export function courseCompletionSteps(options: { db: Db; userId: string; courseId: string; now: number }): BatchStep[] {
  return [{ statement: completeCourseStatement(options) }];
}

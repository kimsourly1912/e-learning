import type { Db } from "#server/utils/db";
import { countAllLearners, countCompletionsByCourse, countFinishedCoursesOfUser, countLearnersByCourse, countLearnersInProgress, countLearnersOfSite } from "./progress.repository";

// The progress feature's part of the author stats (plan M13): counts only, no learner ids leave this feature.

export interface CourseLearningStats {
  learners: number;
  lessonCompletions: number;
}

/** Per course id, for these courses: learners who started it and done lessons. Plus learners who started any of them. */
export async function getLearningStats(options: { db: Db; courseIds: string[] }) {
  const [learners, completions, totalLearners] = await Promise.all([
    countLearnersByCourse(options),
    countCompletionsByCourse(options),
    countAllLearners(options),
  ]);
  const byCourse = new Map<string, CourseLearningStats>();
  const entry = (courseId: string) => byCourse.get(courseId) ?? { learners: 0, lessonCompletions: 0 };
  for (const row of learners) byCourse.set(row.courseId, { ...entry(row.courseId), learners: Number(row.learners) });
  for (const row of completions) byCourse.set(row.courseId, { ...entry(row.courseId), lessonCompletions: Number(row.completions) });
  return { byCourse, totalLearners: Number(totalLearners) };
}

/** How many learners ever started this course, finished ones too. */
export async function countCourseLearners(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return Number(await countAllLearners({ db, courseIds: [courseId] }));
}

/** How many learners started this course and haven't completed it (a count only; M23 Review warnings). */
export function countCourseLearnersInProgress(options: { db: Db; courseId: string }) {
  return countLearnersInProgress(options);
}

/** How many courses this learner has finished, for the admin who reads their author application (M27). */
export function countFinishedCourses(options: { db: Db; userId: string }) {
  return countFinishedCoursesOfUser(options);
}

/** Accounts that started at least one course, on the whole site (the admin's stats, M28). */
export function countLearners(db: Db) {
  return countLearnersOfSite(db);
}

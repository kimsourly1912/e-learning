import type { Db } from "#server/utils/db";
import { countAllLearners, countCompletionsByCourse, countLearnersByCourse, countLearnersInProgress } from "./progress.repository";

// The progress feature's part of the author stats (plan M13): counts only, no learner ids leave this feature.

export interface CourseLearningStats {
  learners: number;
  lessonCompletions: number;
}

/** Per course id: learners who started it and done lessons. Plus learners who started any course. */
export async function getLearningStats(options: { db: Db }) {
  const { db } = options;
  const [learners, completions, totalLearners] = await Promise.all([
    countLearnersByCourse(db),
    countCompletionsByCourse(db),
    countAllLearners(db),
  ]);
  const byCourse = new Map<string, CourseLearningStats>();
  const entry = (courseId: string) => byCourse.get(courseId) ?? { learners: 0, lessonCompletions: 0 };
  for (const row of learners) byCourse.set(row.courseId, { ...entry(row.courseId), learners: Number(row.learners) });
  for (const row of completions) byCourse.set(row.courseId, { ...entry(row.courseId), lessonCompletions: Number(row.completions) });
  return { byCourse, totalLearners: Number(totalLearners) };
}

/** How many learners started this course and haven't completed it (a count only; M23 Review warnings). */
export function countCourseLearnersInProgress(options: { db: Db; courseId: string }) {
  return countLearnersInProgress(options);
}

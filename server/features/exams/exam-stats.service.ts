import type { Db } from "#server/utils/db";
import { countAllPassedLearners, countTriesByCourse } from "./exams.repository";

// The exams feature's part of the author stats (plan M13): counts only, no learner ids leave this feature.

export interface CourseExamStats {
  passedTries: number;
  /** Passed or failed; open tries are left out (owner's decision, M13). */
  closedTries: number;
  passedLearners: number;
}

/** Per course id: passed and closed tries and learners who passed. Plus learners who passed any exam. */
export async function getExamStats(options: { db: Db }) {
  const { db } = options;
  const [rows, totalPassedLearners] = await Promise.all([countTriesByCourse(db), countAllPassedLearners(db)]);
  const byCourse = new Map<string, CourseExamStats>(rows.map((row) => [row.courseId, {
    passedTries: Number(row.passedTries),
    closedTries: Number(row.closedTries),
    passedLearners: Number(row.passedLearners),
  }]));
  return { byCourse, totalPassedLearners: Number(totalPassedLearners) };
}

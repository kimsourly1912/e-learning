import { listCourses } from "#server/features/courses";
import { getExamStats } from "#server/features/exams";
import { getLearningStats } from "#server/features/progress";
import type { Db } from "#server/utils/db";
import { toStatsOverview } from "./stats.mappers";

// Author stats (plan M13). This feature owns no table: each count comes from the feature that owns its rows.

/** Learners, lesson completions and the exam pass rate, per course and in total, all time. */
export async function getStatsOverview(options: { db: Db }) {
  const { db } = options;
  const [courses, learning, exams] = await Promise.all([listCourses({ db }), getLearningStats({ db }), getExamStats({ db })]);
  return toStatsOverview({ courses, learning, exams });
}

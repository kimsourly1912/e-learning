import { listCourses } from "#server/features/courses";
import { getExamStats } from "#server/features/exams";
import { getLearningStats } from "#server/features/progress";
import type { Db } from "#server/utils/db";
import { toStatsOverview } from "./stats.mappers";

// Author stats (plan M13). This feature owns no table: each count comes from the feature that owns its rows.

/** Learners, lesson completions and the exam pass rate, per course and in total, all time, for the author's own courses (M27). */
export async function getStatsOverview(options: { db: Db; actorId: string }) {
  const { db, actorId } = options;
  const courses = await listCourses({ db, actorId });
  const courseIds = courses.map((course) => course.id);
  const [learning, exams] = await Promise.all([getLearningStats({ db, courseIds }), getExamStats({ db, courseIds })]);
  return toStatsOverview({ courses, learning, exams });
}

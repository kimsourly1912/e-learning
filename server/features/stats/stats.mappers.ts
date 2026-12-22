import type { CourseStats, StatsOverview } from "#shared/contracts/stats";
import type { CourseExamStats } from "#server/features/exams";
import type { CourseLearningStats } from "#server/features/progress";
import { passRatePercent } from "./stats.rules";

// What the author stats page gets: counts per course and in total, never a learner id.

export interface StatsParts {
  courses: { id: string; title: string; status: CourseStats["status"] }[];
  learning: { byCourse: Map<string, CourseLearningStats>; totalLearners: number };
  exams: { byCourse: Map<string, CourseExamStats>; totalPassedLearners: number };
}

export function toStatsOverview(parts: StatsParts): StatsOverview {
  const { courses, learning, exams } = parts;
  const rows: CourseStats[] = courses.map((course) => {
    const done = learning.byCourse.get(course.id) ?? { learners: 0, lessonCompletions: 0 };
    const tries = exams.byCourse.get(course.id) ?? { passedTries: 0, closedTries: 0, passedLearners: 0 };
    return {
      courseId: course.id,
      title: course.title,
      status: course.status,
      ...done,
      ...tries,
      passRatePercent: passRatePercent({ passedTries: tries.passedTries, closedTries: tries.closedTries }),
    };
  });
  const sum = (pick: (row: CourseStats) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const passedTries = sum((row) => row.passedTries);
  const closedTries = sum((row) => row.closedTries);
  return {
    courses: rows,
    totals: {
      learners: learning.totalLearners,
      lessonCompletions: sum((row) => row.lessonCompletions),
      passedTries,
      closedTries,
      passRatePercent: passRatePercent({ passedTries, closedTries }),
      passedLearners: exams.totalPassedLearners,
    },
  };
}

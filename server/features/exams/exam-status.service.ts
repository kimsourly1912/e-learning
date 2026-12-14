import type { Db } from "#server/utils/db";
import { listMyTryStates } from "./exams.repository";
import type { LearnerExamStatus } from "./exams.rules";
import { examStatus } from "./exams.rules";

// The exams feature's part of the signed-in summary: the exam state of a few courses, read only. The exam page itself
// still closes an expired try and issues a waiting certificate on its own read.

/** At most this many courses per call: the user id and the ids stay under D1's 100 bound parameters. */
export const EXAM_STATUS_MAX_COURSES = 90;

export interface ExamStatusesOptions {
  db: Db;
  /** From the session actor, never from the client. */
  userId: string;
  /** Courses the learner may study, with whether every visible lesson is done. */
  courses: readonly { id: string; examUnlocked: boolean }[];
  now: number;
}

/** Per course id: the learner's exam state, decided by the same rule as the exam page. */
export async function getExamStatuses(options: ExamStatusesOptions) {
  const { db, userId, courses, now } = options;
  const byCourse = new Map<string, LearnerExamStatus>();
  if (courses.length === 0) return byCourse;
  if (courses.length > EXAM_STATUS_MAX_COURSES) throw new Error(`getExamStatuses takes at most ${EXAM_STATUS_MAX_COURSES} courses`);
  const rows = await listMyTryStates({ db, userId, courseIds: courses.map((course) => course.id) });
  for (const course of courses) {
    const tries = rows.filter((row) => row.courseId === course.id);
    byCourse.set(course.id, examStatus({ tries, examUnlocked: course.examUnlocked, now }));
  }
  return byCourse;
}

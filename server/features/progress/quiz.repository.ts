import { and, desc, eq } from "drizzle-orm";
import { quizAttempts } from "#server/db/schema/progress";
import type { Db } from "#server/utils/db";

// Lesson quiz tries (plan M9). Reads run; writes return statements for the service's one batch. Every query is
// scoped by the session's user id.

export interface QuizAttemptValues {
  id: string;
  userId: string;
  courseId: string;
  lessonId: string;
  answersJson: string;
  correctCount: number;
  questionCount: number;
  scorePercent: number;
  passed: boolean;
  now: number;
}

/** One graded try. The table's checks refuse a score or a pass its counts don't give. */
export function insertQuizAttemptStatement(options: QuizAttemptValues & { db: Db }) {
  const { db, now, ...values } = options;
  return db.insert(quizAttempts).values({ ...values, createdAt: now });
}

/** The learner's tries of one quiz, newest first. */
export function listMyQuizAttempts(options: { db: Db; userId: string; lessonId: string }) {
  const { db, userId, lessonId } = options;
  return db
    .select({ id: quizAttempts.id, scorePercent: quizAttempts.scorePercent, passed: quizAttempts.passed, createdAt: quizAttempts.createdAt })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.lessonId, lessonId)))
    .orderBy(desc(quizAttempts.createdAt), desc(quizAttempts.id))
    .all();
}

import { and, asc, eq, isNull } from "drizzle-orm";
import { questions } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// GRADES ON THE SERVER: reads a lesson quiz's answer keys for quiz.service.ts's gradeQuizAnswers, which returns only
// right or wrong per question and the explanation, never a key (owner's decision, Dec 11, M9). Allowed by
// test/unit/answer-keys.test.ts; only quiz.service.ts may import this function.

/** A quiz lesson's live questions in quiz order, with their answer keys and explanations. */
export function listQuizAnswerKeys(options: { db: Db; lessonId: string }) {
  const { db, lessonId } = options;
  return db
    .select({
      id: questions.id,
      version: questions.version,
      type: questions.type,
      answerKeyJson: questions.answerKeyJson,
      explanation: questions.explanation,
    })
    .from(questions)
    .where(and(eq(questions.lessonId, lessonId), eq(questions.pool, "lesson"), isNull(questions.removedAt)))
    .orderBy(asc(questions.sortOrder), asc(questions.id))
    .all();
}

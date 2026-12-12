import { and, asc, eq, isNull } from "drizzle-orm";
import { questions } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// Learner reads of a lesson quiz (plan M9): content_json only, never the answer key or the explanation
// (test/unit/answer-keys.test.ts). Grading reads its keys through quiz-grading.repository.ts.

/** A quiz lesson's live questions in quiz order, as a learner may see them. */
export function listLearnerQuizQuestions(options: { db: Db; lessonId: string }) {
  const { db, lessonId } = options;
  return db
    .select({
      id: questions.id,
      version: questions.version,
      type: questions.type,
      prompt: questions.prompt,
      contentJson: questions.contentJson,
    })
    .from(questions)
    .where(and(eq(questions.lessonId, lessonId), eq(questions.pool, "lesson"), isNull(questions.removedAt)))
    .orderBy(asc(questions.sortOrder), asc(questions.id))
    .all();
}

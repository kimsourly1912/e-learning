import { and, asc, eq, isNull } from "drizzle-orm";
import { questions, sections } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// COPIES ANSWER KEYS INTO A NEW EXAM TRY (plan M10): reads the live exam pool with its keys for exam.service.ts's
// drawExamQuestions, whose copies go straight into exam_try_questions, so an edit mid-try never changes grading.
// Allowed by test/unit/answer-keys.test.ts; only exam.service.ts may import these functions.

/** The course's live exam pool (live questions in live sections), with content and answer keys. */
export function listExamPoolForDraw(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db
    .select({
      id: questions.id,
      sectionId: questions.sectionId,
      type: questions.type,
      prompt: questions.prompt,
      contentJson: questions.contentJson,
      answerKeyJson: questions.answerKeyJson,
    })
    .from(questions)
    .innerJoin(sections, eq(sections.id, questions.sectionId))
    .where(and(eq(questions.courseId, courseId), eq(questions.pool, "exam"), isNull(questions.removedAt), isNull(sections.removedAt)))
    .orderBy(asc(questions.id))
    .all();
}

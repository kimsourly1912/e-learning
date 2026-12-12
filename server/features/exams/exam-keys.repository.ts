import { asc, eq } from "drizzle-orm";
import { examTryQuestions } from "#server/db/schema/exams";
import type { Db } from "#server/utils/db";

// GRADES EXAM TRIES ON THE SERVER (plan M10): writes a new try's copied questions with their answer keys, and reads
// them back for grading. Its callers in exams.service.ts send nothing of a key to the browser: grading returns right
// or wrong per question, and only section scores leave the server. Allowed by test/unit/answer-keys.test.ts; only
// exams.service.ts may import these functions.

export interface TryQuestionCopy {
  questionId: string;
  sectionId: string;
  contentJson: string;
  answerKeyJson: string;
}

/** Rows per insert: at most 9 values each (the columns left out may be sent as nulls), under D1's 100 bound parameters. */
export const TRY_QUESTION_ROWS_PER_STATEMENT = 10;

/** Inserts a try's questions at positions 1, 2, 3... in pieces under D1's parameter limit. */
export function insertTryQuestionsStatements(options: { db: Db; tryId: string; copies: readonly TryQuestionCopy[] }) {
  const { db, tryId, copies } = options;
  const rows = copies.map((copy, index) => ({ tryId, position: index + 1, ...copy }));
  const statements = [];
  for (let start = 0; start < rows.length; start += TRY_QUESTION_ROWS_PER_STATEMENT) {
    statements.push(db.insert(examTryQuestions).values(rows.slice(start, start + TRY_QUESTION_ROWS_PER_STATEMENT)));
  }
  return statements;
}

/** A try's copied questions with their keys and saved answers, by position, for grading. */
export function listTryAnswerKeys(options: { db: Db; tryId: string }) {
  const { db, tryId } = options;
  return db
    .select({
      position: examTryQuestions.position,
      sectionId: examTryQuestions.sectionId,
      contentJson: examTryQuestions.contentJson,
      answerKeyJson: examTryQuestions.answerKeyJson,
      answerJson: examTryQuestions.answerJson,
    })
    .from(examTryQuestions)
    .where(eq(examTryQuestions.tryId, tryId))
    .orderBy(asc(examTryQuestions.position))
    .all();
}

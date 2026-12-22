// Test helper: answers built from the stored answer keys (tests may read them; the app never does). Learner code
// reads questions through getQuiz only.
import { and, asc, eq, isNull } from "drizzle-orm";
import type { QuizAnswer, QuizSubmitInput } from "#shared/contracts/quiz";
import { questions } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

type Answers = QuizSubmitInput["answers"];

interface RightAnswerOptions {
  type: string;
  key: Record<string, unknown>;
}

function rightAnswer(options: RightAnswerOptions): QuizAnswer {
  const { type, key } = options;
  switch (type) {
    case "single":
      return { type: "single", choiceId: (key.correct as string[])[0]! };
    case "multi":
      return { type: "multi", choiceIds: key.correct as string[] };
    case "true_false":
      return { type: "true_false", value: key.correct as boolean };
    case "fill_blank":
      return { type: "fill_blank", text: ` ${(key.accepted as string[])[0]!.toUpperCase()} ` };
    case "matching":
      return { type: "matching", pairs: key.pairs as [string, string][] };
    case "ordering":
      return { type: "ordering", itemIds: key.order as string[] };
    default:
      throw new Error(`unknown type ${type}`);
  }
}

interface PartlyRightAnswerOptions {
  type: string;
  key: Record<string, unknown>;
}

/** A partly right answer for the types that can be partly right; a plain wrong one for the others. */
function partlyRightAnswer(options: PartlyRightAnswerOptions): QuizAnswer {
  const { type, key } = options;
  const right = rightAnswer({ type, key });
  switch (right.type) {
    case "single":
      return { type: "single", choiceId: "cnotachoice" };
    case "multi":
      return { type: "multi", choiceIds: right.choiceIds.slice(0, 1) };
    case "true_false":
      return { type: "true_false", value: !right.value };
    case "fill_blank":
      return { type: "fill_blank", text: "wrong" };
    case "matching": {
      // First pair right, the rest rotated.
      const rights = right.pairs.map(([, r]) => r);
      return { type: "matching", pairs: right.pairs.map(([l], index) => [l, index === 0 ? rights[0]! : rights[index === rights.length - 1 ? 1 : index + 1]!]) };
    }
    case "ordering": {
      const [first, ...rest] = right.itemIds;
      return { type: "ordering", itemIds: [first!, ...rest.reverse()] };
    }
  }
}

export interface QuizAnswersOptions {
  db: Db;
  lessonId: string;
  /** Question positions (0-based) to answer partly right (wrong). */
  wrong?: readonly number[];
  /** Question positions to leave blank. */
  blank?: readonly number[];
}

/** One entry per live question of the quiz, at its current version. */
export async function quizAnswers(options: QuizAnswersOptions): Promise<Answers> {
  const { db, lessonId, wrong = [], blank = [] } = options;
  const rows = await db
    .select({ id: questions.id, version: questions.version, type: questions.type, key: questions.answerKeyJson })
    .from(questions)
    .where(and(eq(questions.lessonId, lessonId), isNull(questions.removedAt)))
    .orderBy(asc(questions.sortOrder), asc(questions.id))
    .all();
  return rows.map((row, index) => {
    const key = JSON.parse(row.key) as Record<string, unknown>;
    let answer: QuizAnswer | null = rightAnswer({ type: row.type, key });
    if (wrong.includes(index)) answer = partlyRightAnswer({ type: row.type, key });
    if (blank.includes(index)) answer = null;
    return { questionId: row.id, version: row.version, answer };
  });
}

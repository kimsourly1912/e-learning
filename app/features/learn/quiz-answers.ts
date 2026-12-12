import type { ExamQuestion } from "#shared/contracts/exam";
import type { QuizAnswer, QuizQuestion, QuizSubmitInput } from "#shared/contracts/quiz";

// The quiz and exam forms' state, kept apart from the components so it can be tested without a browser. The draft
// holds what the learner picked or typed; toAnswer turns it into the answer the server grades. A question with
// nothing picked is sent as a blank (null), which the server counts as wrong.

/** A question as a learner sees it, in a quiz (named by id) or an exam try (named by position). */
export type LearnerQuestion = QuizQuestion | ExamQuestion;

export type QuizDraftEntry =
  | { type: "single"; choiceId: string }
  | { type: "multi"; choiceIds: string[] }
  | { type: "true_false"; value: "true" | "false" }
  | { type: "fill_blank"; text: string }
  /** leftId -> rightId */
  | { type: "matching"; pairs: Record<string, string> }
  | { type: "ordering"; itemIds: string[] };

export type QuizDraft = Record<string, QuizDraftEntry | undefined>;

/** A fresh form: nothing picked, and ordering items in the order the server sent them. */
export function emptyQuizDraft(questions: readonly QuizQuestion[]): QuizDraft {
  const draft: QuizDraft = {};
  for (const question of questions) draft[question.id] = draftFromAnswer(question, null);
  return draft;
}

/**
 * The form entry for an answer the server holds (an exam try's saved answer), or the fresh entry for none: nothing
 * picked, and an ordering list in the order the server sent it.
 */
export function draftFromAnswer(question: LearnerQuestion, answer: QuizAnswer | null): QuizDraftEntry | undefined {
  if (!answer || answer.type !== question.type) {
    return question.type === "ordering" ? { type: "ordering", itemIds: question.items.map((item) => item.id) } : undefined;
  }
  switch (answer.type) {
    case "single":
    case "fill_blank":
      return { ...answer };
    case "multi":
      return { type: "multi", choiceIds: [...answer.choiceIds] };
    case "true_false":
      return { type: "true_false", value: answer.value ? "true" : "false" };
    case "matching":
      return { type: "matching", pairs: Object.fromEntries(answer.pairs) };
    case "ordering":
      return { type: "ordering", itemIds: [...answer.itemIds] };
  }
}

/** The answer to send for one question, or null for a blank. */
export function toAnswer(question: Pick<LearnerQuestion, "type">, entry: QuizDraftEntry | undefined): QuizAnswer | null {
  if (!entry || entry.type !== question.type) return null;
  switch (entry.type) {
    case "single":
      return entry.choiceId === "" ? null : entry;
    case "multi":
      return entry.choiceIds.length === 0 ? null : { type: "multi", choiceIds: [...entry.choiceIds] };
    case "true_false":
      return { type: "true_false", value: entry.value === "true" };
    case "fill_blank":
      return entry.text.trim() === "" ? null : entry;
    case "matching": {
      const pairs = Object.entries(entry.pairs).filter(([, right]) => right !== "");
      return pairs.length === 0 ? null : { type: "matching", pairs };
    }
    case "ordering":
      // An order is always an answer: the list on screen is one.
      return { type: "ordering", itemIds: [...entry.itemIds] };
  }
}

/** One entry per question, with the version it was read at, in quiz order. */
export function toSubmitAnswers(questions: readonly QuizQuestion[], draft: QuizDraft): QuizSubmitInput["answers"] {
  return questions.map((question) => ({ questionId: question.id, version: question.version, answer: toAnswer(question, draft[question.id]) }));
}

/** Questions that would be sent blank. */
export function unansweredCount(questions: readonly QuizQuestion[], draft: QuizDraft) {
  return questions.filter((question) => toAnswer(question, draft[question.id]) === null).length;
}

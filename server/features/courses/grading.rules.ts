import type { QuizAnswer } from "#shared/contracts/quiz";
import { normalizeAnswerText } from "#shared/questions";
import type { AnswerKey } from "./questions.rules";

// Grading, as pure functions for the six question types (plan M9). Each question is all or nothing (owner's
// decision, Dec 11, M9): a partly right multi-select, matching or ordering is wrong. A blank, an answer of another
// type or an id the question doesn't have is wrong too. The final exam (M10) grades its copied keys with the same
// functions.

interface SameSetOptions {
  a: readonly string[];
  b: readonly string[];
}

function sameSet(options: SameSetOptions) {
  const { a, b } = options;
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

/** Whether one answer is fully right. */
export function isAnswerCorrect(options: { key: AnswerKey; answer: QuizAnswer | null }) {
  const { key, answer } = options;
  if (answer === null) return false;
  switch (key.type) {
    case "single":
      return answer.type === "single" && key.correct.length === 1 && key.correct[0] === answer.choiceId;
    case "multi":
      // Every right choice and nothing else.
      return answer.type === "multi" && key.correct.length > 0 && sameSet({ a: key.correct, b: answer.choiceIds });
    case "true_false":
      return answer.type === "true_false" && answer.value === key.correct;
    case "fill_blank": {
      if (answer.type !== "fill_blank") return false;
      // Accepted answers are never empty (shared/questions.ts), so an empty answer matches none.
      const typed = normalizeAnswerText(answer.text);
      return key.accepted.some((accepted) => normalizeAnswerText(accepted) === typed);
    }
    case "matching": {
      if (answer.type !== "matching") return false;
      // Each left item paired once, every pair right, and no pair left out.
      const given = new Map<string, string>();
      for (const [left, right] of answer.pairs) {
        if (given.has(left)) return false;
        given.set(left, right);
      }
      return given.size === key.pairs.length && key.pairs.every(([left, right]) => given.get(left) === right);
    }
    case "ordering":
      return answer.type === "ordering"
        && answer.itemIds.length === key.order.length
        && key.order.every((id, index) => answer.itemIds[index] === id);
  }
}

export interface QuizScore {
  /** Rounded down, so 69.9% is 69 and never reads as a pass. */
  scorePercent: number;
  passed: boolean;
}

/** The score of a try: right questions over all questions; a pass at `passPercent` or more. */
export function quizScore(options: { correctCount: number; questionCount: number; passPercent: number }): QuizScore {
  const { correctCount, questionCount, passPercent } = options;
  if (!Number.isInteger(questionCount) || questionCount < 1) throw new Error("a quiz has at least one question");
  if (!Number.isInteger(correctCount) || correctCount < 0 || correctCount > questionCount) throw new Error("correctCount out of range");
  // Whole numbers only: 7 of 10 at 70% passes exactly, with no floating point in the way.
  return { scorePercent: Math.floor((correctCount * 100) / questionCount), passed: correctCount * 100 >= questionCount * passPercent };
}

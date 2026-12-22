import { describe, expect, it } from "vitest";
import type { QuizQuestion } from "#shared/contracts/quiz";
import { draftFromAnswer, emptyQuizDraft, toAnswer, toSubmitAnswers, unansweredCount } from "~/features/learn/utils/quiz-answers";

const QUESTIONS: QuizQuestion[] = [
  { type: "single", id: "q1", version: 1, prompt: "One?", choices: [{ id: "ca", text: "A" }, { id: "cb", text: "B" }] },
  { type: "multi", id: "q2", version: 2, prompt: "Many?", choices: [{ id: "cc", text: "C" }, { id: "cd", text: "D" }] },
  { type: "true_false", id: "q3", version: 1, prompt: "True?" },
  { type: "fill_blank", id: "q4", version: 1, prompt: "Fill?" },
  { type: "matching", id: "q5", version: 1, prompt: "Match?", left: [{ id: "l1", text: "x" }, { id: "l2", text: "y" }], right: [{ id: "r1", text: "1" }, { id: "r2", text: "2" }] },
  { type: "ordering", id: "q6", version: 3, prompt: "Order?", items: [{ id: "i2", text: "b" }, { id: "i1", text: "a" }] },
];

describe("quiz form answers", () => {
  it("a fresh form sends blanks, except ordering, whose list on screen is an answer", () => {
    const draft = emptyQuizDraft(QUESTIONS);
    expect(unansweredCount({ questions: QUESTIONS, draft })).toBe(5);
    expect(toSubmitAnswers({ questions: QUESTIONS, draft })).toEqual([
      { questionId: "q1", version: 1, answer: null },
      { questionId: "q2", version: 2, answer: null },
      { questionId: "q3", version: 1, answer: null },
      { questionId: "q4", version: 1, answer: null },
      { questionId: "q5", version: 1, answer: null },
      { questionId: "q6", version: 3, answer: { type: "ordering", itemIds: ["i2", "i1"] } },
    ]);
  });

  it("turns picks into answers; spaces only, no picks and empty matches stay blank", () => {
    const draft = {
      ...emptyQuizDraft(QUESTIONS),
      q1: { type: "single" as const, choiceId: "cb" },
      q2: { type: "multi" as const, choiceIds: [] },
      q3: { type: "true_false" as const, value: "false" as const },
      q4: { type: "fill_blank" as const, text: "   " },
      q5: { type: "matching" as const, pairs: { l1: "r2", l2: "" } },
    };
    expect(unansweredCount({ questions: QUESTIONS, draft })).toBe(2);
    expect(toSubmitAnswers({ questions: QUESTIONS, draft }).map((entry) => entry.answer)).toEqual([
      { type: "single", choiceId: "cb" },
      null,
      { type: "true_false", value: false },
      null,
      { type: "matching", pairs: [["l1", "r2"]] },
      { type: "ordering", itemIds: ["i2", "i1"] },
    ]);
  });
});

describe("exam form answers", () => {
  it("rebuilds the form from saved answers, and sends them back unchanged", () => {
    const saved = [
      { type: "single" as const, choiceId: "cb" },
      { type: "multi" as const, choiceIds: ["cc", "cd"] },
      { type: "true_false" as const, value: false },
      { type: "fill_blank" as const, text: "primary" },
      { type: "matching" as const, pairs: [["l1", "r2"], ["l2", "r1"]] as [string, string][] },
      { type: "ordering" as const, itemIds: ["i1", "i2"] },
    ];
    QUESTIONS.forEach((question, index) => {
      expect(toAnswer({ question, entry: draftFromAnswer({ question, answer: saved[index]! }) })).toEqual(saved[index]);
    });
  });

  it("an unanswered question starts blank, and an ordering list in the order sent", () => {
    expect(QUESTIONS.map((question) => draftFromAnswer({ question, answer: null }))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { type: "ordering", itemIds: ["i2", "i1"] },
    ]);
  });
});

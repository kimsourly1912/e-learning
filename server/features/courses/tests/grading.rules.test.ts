import { describe, expect, it } from "vitest";
import { QUIZ_PASS_PERCENT } from "#shared/quizzes";
import { isAnswerCorrect, quizScore } from "#server/features/courses/grading.rules";
import type { AnswerKey } from "#server/features/courses/questions.rules";

// Grading for the six question types (plan M9). Each question is all or nothing (owner's decision, Dec 11, M9).

describe("isAnswerCorrect", () => {
  it("single choice: only the one right choice", () => {
    const key: AnswerKey = { type: "single", correct: ["cright"] };
    expect(isAnswerCorrect({ key, answer: { type: "single", choiceId: "cright" } })).toBe(true);
    expect(isAnswerCorrect({ key, answer: { type: "single", choiceId: "cwrong" } })).toBe(false);
  });

  it("multiple select: every right choice and no other; partly right is wrong", () => {
    const key: AnswerKey = { type: "multi", correct: ["ca", "cb"] };
    expect(isAnswerCorrect({ key, answer: { type: "multi", choiceIds: ["cb", "ca"] } })).toBe(true);
    // Partly right: one right choice missing, or a wrong one added.
    expect(isAnswerCorrect({ key, answer: { type: "multi", choiceIds: ["ca"] } })).toBe(false);
    expect(isAnswerCorrect({ key, answer: { type: "multi", choiceIds: ["ca", "cb", "cc"] } })).toBe(false);
    expect(isAnswerCorrect({ key, answer: { type: "multi", choiceIds: [] } })).toBe(false);
    // A repeated id is still the same picks.
    expect(isAnswerCorrect({ key, answer: { type: "multi", choiceIds: ["ca", "cb", "ca"] } })).toBe(true);
  });

  it("true or false", () => {
    const key: AnswerKey = { type: "true_false", correct: false };
    expect(isAnswerCorrect({ key, answer: { type: "true_false", value: false } })).toBe(true);
    expect(isAnswerCorrect({ key, answer: { type: "true_false", value: true } })).toBe(false);
  });

  it("fill in the blank: any accepted answer, ignoring case and extra spaces; empty is wrong", () => {
    const key: AnswerKey = { type: "fill_blank", accepted: ["Primary key", "PK"] };
    expect(isAnswerCorrect({ key, answer: { type: "fill_blank", text: "  primary   KEY " } })).toBe(true);
    expect(isAnswerCorrect({ key, answer: { type: "fill_blank", text: "pk" } })).toBe(true);
    expect(isAnswerCorrect({ key, answer: { type: "fill_blank", text: "primary" } })).toBe(false);
    expect(isAnswerCorrect({ key, answer: { type: "fill_blank", text: "   " } })).toBe(false);
  });

  it("matching: every pair right, each left item once; partly right is wrong", () => {
    const key: AnswerKey = { type: "matching", pairs: [["l1", "r2"], ["l2", "r3"], ["l3", "r1"]] };
    expect(isAnswerCorrect({ key, answer: { type: "matching", pairs: [["l3", "r1"], ["l1", "r2"], ["l2", "r3"]] } })).toBe(true);
    // Two of three right.
    expect(isAnswerCorrect({ key, answer: { type: "matching", pairs: [["l1", "r2"], ["l2", "r1"], ["l3", "r3"]] } })).toBe(false);
    // A pair left out.
    expect(isAnswerCorrect({ key, answer: { type: "matching", pairs: [["l1", "r2"], ["l2", "r3"]] } })).toBe(false);
    // A left item paired twice, even when its last pair is right.
    expect(isAnswerCorrect({ key, answer: { type: "matching", pairs: [["l1", "r3"], ["l1", "r2"], ["l2", "r3"], ["l3", "r1"]] } })).toBe(false);
    // Every pair right plus one more (an item the question doesn't have).
    expect(isAnswerCorrect({ key, answer: { type: "matching", pairs: [["l1", "r2"], ["l2", "r3"], ["l3", "r1"], ["l9", "r1"]] } })).toBe(false);
  });

  it("ordering: the exact order; partly right is wrong", () => {
    const key: AnswerKey = { type: "ordering", order: ["i3", "i1", "i2"] };
    expect(isAnswerCorrect({ key, answer: { type: "ordering", itemIds: ["i3", "i1", "i2"] } })).toBe(true);
    // First step right, the other two swapped.
    expect(isAnswerCorrect({ key, answer: { type: "ordering", itemIds: ["i3", "i2", "i1"] } })).toBe(false);
    expect(isAnswerCorrect({ key, answer: { type: "ordering", itemIds: ["i3", "i1"] } })).toBe(false);
    expect(isAnswerCorrect({ key, answer: { type: "ordering", itemIds: ["i3", "i1", "i2", "i2"] } })).toBe(false);
  });

  it("a blank or an answer of another type is wrong", () => {
    const key: AnswerKey = { type: "true_false", correct: true };
    expect(isAnswerCorrect({ key, answer: null })).toBe(false);
    expect(isAnswerCorrect({ key, answer: { type: "single", choiceId: "true" } })).toBe(false);
    expect(isAnswerCorrect({ key: { type: "single", correct: ["ca"] }, answer: { type: "multi", choiceIds: ["ca"] } })).toBe(false);
  });
});

describe("quizScore", () => {
  it("passes at exactly 70% and rounds the score down", () => {
    expect(quizScore({ correctCount: 7, questionCount: 10, passPercent: 70 })).toEqual({ scorePercent: 70, passed: true });
    expect(quizScore({ correctCount: 6, questionCount: 10, passPercent: 70 })).toEqual({ scorePercent: 60, passed: false });
    // 2 of 3 is 66.6%: shown as 66, a fail.
    expect(quizScore({ correctCount: 2, questionCount: 3, passPercent: 70 })).toEqual({ scorePercent: 66, passed: false });
    // 69 of 99 is 69.69%: never rounded up into a pass.
    expect(quizScore({ correctCount: 69, questionCount: 99, passPercent: 70 })).toEqual({ scorePercent: 69, passed: false });
    expect(quizScore({ correctCount: 1, questionCount: 1, passPercent: 70 })).toEqual({ scorePercent: 100, passed: true });
    expect(quizScore({ correctCount: 0, questionCount: 1, passPercent: 70 })).toEqual({ scorePercent: 0, passed: false });
  });

  it("refuses impossible counts", () => {
    expect(() => quizScore({ correctCount: 0, questionCount: 0, passPercent: 70 })).toThrow();
    expect(() => quizScore({ correctCount: 3, questionCount: 2, passPercent: 70 })).toThrow();
  });

  it("the shared pass mark is the one the table's check uses (70)", () => {
    expect(QUIZ_PASS_PERCENT).toBe(70);
  });
});

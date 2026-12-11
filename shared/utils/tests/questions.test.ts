import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { examPoolMinimum, normalizeAnswerText, questionInputSchema } from "#shared/questions";

function valid(input: unknown) {
  return v.safeParse(questionInputSchema, input).success;
}

const base = { prompt: "Question?", explanation: null };
const yes = { text: "Yes", correct: true };
const no = { text: "No", correct: false };

describe("questionInputSchema", () => {
  it("single choice needs exactly one correct choice, multiple select at least one", () => {
    expect(valid({ type: "single", ...base, choices: [yes, no] })).toBe(true);
    expect(valid({ type: "single", ...base, choices: [yes, { text: "Also", correct: true }] })).toBe(false);
    expect(valid({ type: "single", ...base, choices: [no, { text: "Never", correct: false }] })).toBe(false);
    expect(valid({ type: "multi", ...base, choices: [yes, { text: "Also", correct: true }] })).toBe(true);
    expect(valid({ type: "multi", ...base, choices: [no, { text: "Never", correct: false }] })).toBe(false);
  });

  it("refuses too few or too many choices, and two that read the same", () => {
    expect(valid({ type: "single", ...base, choices: [yes] })).toBe(false);
    const nine = Array.from({ length: 9 }, (_, index) => ({ text: `C${index}`, correct: index === 0 }));
    expect(valid({ type: "single", ...base, choices: nine })).toBe(false);
    expect(valid({ type: "single", ...base, choices: [yes, { text: " yes ", correct: false }] })).toBe(false);
  });

  it("checks fill in the blank, matching and ordering lists", () => {
    expect(valid({ type: "fill_blank", ...base, acceptedAnswers: ["FROM"] })).toBe(true);
    expect(valid({ type: "fill_blank", ...base, acceptedAnswers: [] })).toBe(false);
    expect(valid({ type: "fill_blank", ...base, acceptedAnswers: ["From", "from"] })).toBe(false);
    expect(valid({ type: "matching", ...base, pairs: [{ left: "A", right: "1" }, { left: "B", right: "2" }] })).toBe(true);
    expect(valid({ type: "matching", ...base, pairs: [{ left: "A", right: "1" }, { left: "B", right: "1" }] })).toBe(false);
    expect(valid({ type: "ordering", ...base, items: ["a", "b"] })).toBe(true);
    expect(valid({ type: "ordering", ...base, items: ["a"] })).toBe(false);
    expect(valid({ type: "ordering", ...base, items: ["a", "A"] })).toBe(false);
  });

  it("refuses unknown types and fields, a blank prompt and an over-long explanation", () => {
    expect(valid({ type: "essay", ...base })).toBe(false);
    expect(valid({ type: "true_false", ...base, correct: true, extra: 1 })).toBe(false);
    expect(valid({ type: "true_false", prompt: "  ", explanation: null, correct: true })).toBe(false);
    expect(valid({ type: "true_false", prompt: "P", explanation: "x".repeat(2001), correct: true })).toBe(false);
  });
});

describe("helpers", () => {
  it("compares answers ignoring case and extra spaces", () => {
    expect(normalizeAnswerText("  New   York ")).toBe("new york");
  });

  it("the pool minimum is twice the questions per try", () => {
    expect(examPoolMinimum(10)).toBe(20);
  });
});

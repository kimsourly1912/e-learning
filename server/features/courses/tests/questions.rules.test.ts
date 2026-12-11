import { describe, expect, it } from "vitest";
import type { QuestionInput } from "#shared/questions";
import { canPublish, canUnpublish, isSlugLocked, publishProblems } from "#server/features/courses/publish.rules";
import { decodeQuestion, encodeQuestion } from "#server/features/courses/questions.rules";
import { shuffled } from "#server/utils/random";

const keep = <T>(items: readonly T[]) => [...items];
const reverse = <T>(items: readonly T[]) => [...items].reverse();

function roundTrip(input: QuestionInput, shuffle = reverse) {
  return decodeQuestion(encodeQuestion({ input, shuffle }));
}

describe("encodeQuestion", () => {
  it("keeps choices in the author's order and the correct ones in the key only", () => {
    const encoded = encodeQuestion({
      input: { type: "multi", prompt: "P", explanation: "", choices: [{ text: "A", correct: true }, { text: "B", correct: false }, { text: "C", correct: true }] },
      shuffle: reverse,
    });
    expect(JSON.parse(encoded.contentJson)).toEqual({ choices: [{ id: "c1", text: "A" }, { id: "c2", text: "B" }, { id: "c3", text: "C" }] });
    expect(JSON.parse(encoded.answerKeyJson)).toEqual({ correct: ["c1", "c3"] });
    expect(encoded.explanation).toBeNull();
  });

  it("stores matching's right column and ordering's items shuffled, ids by stored position", () => {
    const matching = encodeQuestion({
      input: { type: "matching", prompt: "P", explanation: null, pairs: [{ left: "A", right: "1" }, { left: "B", right: "2" }, { left: "C", right: "3" }] },
      shuffle: reverse,
    });
    expect(JSON.parse(matching.contentJson)).toEqual({
      left: [{ id: "l1", text: "A" }, { id: "l2", text: "B" }, { id: "l3", text: "C" }],
      right: [{ id: "r1", text: "3" }, { id: "r2", text: "2" }, { id: "r3", text: "1" }],
    });
    expect(JSON.parse(matching.answerKeyJson)).toEqual({ pairs: [["l1", "r3"], ["l2", "r2"], ["l3", "r1"]] });

    const ordering = encodeQuestion({ input: { type: "ordering", prompt: "P", explanation: null, items: ["one", "two", "three"] }, shuffle: reverse });
    expect(JSON.parse(ordering.contentJson)).toEqual({ items: [{ id: "i1", text: "three" }, { id: "i2", text: "two" }, { id: "i3", text: "one" }] });
    expect(JSON.parse(ordering.answerKeyJson)).toEqual({ order: ["i3", "i2", "i1"] });
  });

  it("puts nothing of the answer in content_json for true or false and fill in the blank", () => {
    const trueFalse = encodeQuestion({ input: { type: "true_false", prompt: "P", explanation: null, correct: false }, shuffle: keep });
    expect([trueFalse.contentJson, trueFalse.answerKeyJson]).toEqual(["{}", "{\"correct\":false}"]);
    const blank = encodeQuestion({ input: { type: "fill_blank", prompt: "P", explanation: null, acceptedAnswers: ["Paris", "paris city"] }, shuffle: keep });
    expect([blank.contentJson, blank.answerKeyJson]).toEqual(["{}", "{\"accepted\":[\"Paris\",\"paris city\"]}"]);
  });
});

describe("decodeQuestion", () => {
  it("reads every type back exactly as written, whatever the shuffle", () => {
    const inputs: QuestionInput[] = [
      { type: "single", prompt: "P", explanation: "E", choices: [{ text: "A", correct: false }, { text: "B", correct: true }] },
      { type: "multi", prompt: "P", explanation: null, choices: [{ text: "A", correct: true }, { text: "B", correct: true }] },
      { type: "true_false", prompt: "P", explanation: null, correct: true },
      { type: "fill_blank", prompt: "P", explanation: null, acceptedAnswers: ["x"] },
      { type: "matching", prompt: "P", explanation: null, pairs: [{ left: "A", right: "1" }, { left: "B", right: "2" }, { left: "C", right: "3" }, { left: "D", right: "4" }] },
      { type: "ordering", prompt: "P", explanation: null, items: ["1", "2", "3", "4", "5"] },
    ];
    for (const input of inputs) {
      for (const shuffle of [keep, reverse, shuffled]) expect(roundTrip(input, shuffle)).toEqual(input);
    }
  });

  it("throws on a stored key that points at a missing item (a server bug, not user input)", () => {
    expect(() => decodeQuestion({ type: "ordering", prompt: "P", explanation: null, contentJson: "{\"items\":[]}", answerKeyJson: "{\"order\":[\"i1\"]}" })).toThrow();
    expect(() => decodeQuestion({ type: "single", prompt: "P", explanation: null, contentJson: "{}", answerKeyJson: "{}" })).toThrow();
  });
});

describe("publish rules", () => {
  const ready = { categoryId: "k1", liveLessons: 1, quizLessonsWithoutQuestions: 0, examPoolSize: 20, examQuestionsPerTry: 10 };

  it("lists every problem in a fixed order", () => {
    expect(publishProblems(ready)).toEqual([]);
    expect(publishProblems({ ...ready, examPoolSize: 19 })).toEqual(["EXAM_POOL_TOO_SMALL"]);
    expect(publishProblems({ categoryId: null, liveLessons: 0, quizLessonsWithoutQuestions: 1, examPoolSize: 0, examQuestionsPerTry: 10 })).toEqual([
      "CATEGORY_MISSING",
      "NO_LESSONS",
      "QUIZ_WITHOUT_QUESTIONS",
      "EXAM_POOL_TOO_SMALL",
    ]);
  });

  it("states move draft -> published <-> unpublished only", () => {
    expect([canPublish("draft"), canPublish("unpublished"), canPublish("published")]).toEqual([true, true, false]);
    expect([canUnpublish("draft"), canUnpublish("unpublished"), canUnpublish("published")]).toEqual([false, false, true]);
  });

  it("locks the slug once published_at is set", () => {
    expect([isSlugLocked({ publishedAt: null }), isSlugLocked({ publishedAt: 1 })]).toEqual([false, true]);
  });
});

import { describe, expect, it } from "vitest";
import type { QuestionInput } from "#shared/questions";
import { canPublish, canUnpublish, publishProblems } from "#server/features/courses/publish.rules";
import { decodeQuestion, encodeQuestion } from "#server/features/courses/questions.rules";
import { randomToken, shuffled } from "#server/utils/random";

const keep = <T>(items: readonly T[]) => [...items];
const reverse = <T>(items: readonly T[]) => [...items].reverse();

/** Choice ids in a fixed sequence, so tests can name them: cx1, cx2, ... */
function fixedIds() {
  let next = 0;
  return () => `cx${(next += 1)}`;
}

const realChoiceId = () => `c${randomToken(10)}`;

interface RoundTripOptions {
  input: QuestionInput;
  shuffle?: <T>(items: readonly T[]) => T[];
  choiceId?: () => string;
}

function roundTrip(options: RoundTripOptions) {
  const { input, shuffle = reverse, choiceId = fixedIds() } = options;
  return decodeQuestion(encodeQuestion({ input, shuffle, choiceId }));
}

describe("encodeQuestion", () => {
  it("keeps choices in the author's order and the correct ones in the key only", () => {
    const encoded = encodeQuestion({
      input: { type: "multi", prompt: "P", explanation: "", choices: [{ text: "A", correct: true }, { text: "B", correct: false }, { text: "C", correct: true }] },
      shuffle: reverse,
      choiceId: fixedIds(),
    });
    expect(JSON.parse(encoded.contentJson)).toEqual({ choices: [{ id: "cx1", text: "A" }, { id: "cx2", text: "B" }, { id: "cx3", text: "C" }] });
    expect(JSON.parse(encoded.answerKeyJson)).toEqual({ correct: ["cx1", "cx3"] });
    expect(encoded.explanation).toBeNull();
  });

  it("gives choices random ids, so an id never tells where the author wrote a choice", () => {
    const input: QuestionInput = { type: "single", prompt: "P", explanation: null, choices: [{ text: "A", correct: true }, { text: "B", correct: false }, { text: "C", correct: false }] };
    const first = JSON.parse(encodeQuestion({ input, shuffle: keep, choiceId: realChoiceId }).contentJson) as { choices: { id: string }[] };
    const second = JSON.parse(encodeQuestion({ input, shuffle: keep, choiceId: realChoiceId }).contentJson) as { choices: { id: string }[] };
    const ids = [...first.choices, ...second.choices].map((choice) => choice.id);
    for (const id of ids) expect(id).toMatch(/^c[0-9bcdfghjkmnpqrstvwxz]{10}$/);
    expect(new Set(ids).size).toBe(6);
    expect(ids).not.toContain("c1");
  });

  it("draws again when an id repeats, and gives up on an id maker that always repeats", () => {
    const repeats = ["ca", "ca", "cb"];
    const encoded = encodeQuestion({
      input: { type: "single", prompt: "P", explanation: null, choices: [{ text: "A", correct: false }, { text: "B", correct: true }] },
      shuffle: keep,
      choiceId: () => repeats.shift() ?? "cz",
    });
    expect(JSON.parse(encoded.answerKeyJson)).toEqual({ correct: ["cb"] });
    expect(() => encodeQuestion({
      input: { type: "single", prompt: "P", explanation: null, choices: [{ text: "A", correct: false }, { text: "B", correct: true }] },
      shuffle: keep,
      choiceId: () => "same",
    })).toThrow();
  });

  it("stores matching's right column and ordering's items shuffled, ids by stored position", () => {
    const matching = encodeQuestion({
      input: { type: "matching", prompt: "P", explanation: null, pairs: [{ left: "A", right: "1" }, { left: "B", right: "2" }, { left: "C", right: "3" }] },
      shuffle: reverse,
      choiceId: fixedIds(),
    });
    expect(JSON.parse(matching.contentJson)).toEqual({
      left: [{ id: "l1", text: "A" }, { id: "l2", text: "B" }, { id: "l3", text: "C" }],
      right: [{ id: "r1", text: "3" }, { id: "r2", text: "2" }, { id: "r3", text: "1" }],
    });
    expect(JSON.parse(matching.answerKeyJson)).toEqual({ pairs: [["l1", "r3"], ["l2", "r2"], ["l3", "r1"]] });

    const ordering = encodeQuestion({ input: { type: "ordering", prompt: "P", explanation: null, items: ["one", "two", "three"] }, shuffle: reverse, choiceId: fixedIds() });
    expect(JSON.parse(ordering.contentJson)).toEqual({ items: [{ id: "i1", text: "three" }, { id: "i2", text: "two" }, { id: "i3", text: "one" }] });
    expect(JSON.parse(ordering.answerKeyJson)).toEqual({ order: ["i3", "i2", "i1"] });
  });

  it("puts nothing of the answer in content_json for true or false and fill in the blank", () => {
    const trueFalse = encodeQuestion({ input: { type: "true_false", prompt: "P", explanation: null, correct: false }, shuffle: keep, choiceId: fixedIds() });
    expect([trueFalse.contentJson, trueFalse.answerKeyJson]).toEqual(["{}", "{\"correct\":false}"]);
    const blank = encodeQuestion({ input: { type: "fill_blank", prompt: "P", explanation: null, acceptedAnswers: ["Paris", "paris city"] }, shuffle: keep, choiceId: fixedIds() });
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
      for (const shuffle of [keep, reverse, shuffled]) expect(roundTrip({ input, shuffle })).toEqual(input);
      expect(roundTrip({ input, shuffle: shuffled, choiceId: realChoiceId })).toEqual(input);
    }
  });

  it("throws on a stored key that points at a missing item (a server bug, not user input)", () => {
    expect(() => decodeQuestion({ type: "ordering", prompt: "P", explanation: null, contentJson: "{\"items\":[]}", answerKeyJson: "{\"order\":[\"i1\"]}" })).toThrow();
    expect(() => decodeQuestion({ type: "single", prompt: "P", explanation: null, contentJson: "{}", answerKeyJson: "{}" })).toThrow();
  });

  it("throws on a stored choice key that names a missing choice, repeats one, or has the wrong count", () => {
    const content = JSON.stringify({ choices: [{ id: "ca", text: "A" }, { id: "cb", text: "B" }] });
    const stored = (type: "single" | "multi", correct: string[]) =>
      ({ type, prompt: "P", explanation: null, contentJson: content, answerKeyJson: JSON.stringify({ correct }) });
    expect(() => decodeQuestion(stored("single", ["cz"]))).toThrow(/missing item/);
    expect(() => decodeQuestion(stored("multi", ["ca", "cz"]))).toThrow(/missing item/);
    expect(() => decodeQuestion(stored("multi", ["ca", "ca"]))).toThrow(/repeats/);
    expect(() => decodeQuestion(stored("single", []))).toThrow(/0 correct/);
    expect(() => decodeQuestion(stored("single", ["ca", "cb"]))).toThrow(/2 correct/);
    expect(() => decodeQuestion(stored("multi", []))).toThrow(/0 correct/);
    expect(decodeQuestion(stored("multi", ["cb", "ca"]))).toEqual({
      type: "multi", prompt: "P", explanation: null, choices: [{ text: "A", correct: true }, { text: "B", correct: true }],
    });
  });
});

describe("publish rules", () => {
  const ready = { categoryId: "k1", liveLessons: 1, quizLessonsWithoutQuestions: 0, examPoolSize: 20, examQuestionsPerTry: 10, examEnabled: true };

  it("lists every problem in a fixed order", () => {
    expect(publishProblems(ready)).toEqual([]);
    expect(publishProblems({ ...ready, examPoolSize: 19 })).toEqual(["EXAM_POOL_TOO_SMALL"]);
    expect(publishProblems({ categoryId: null, liveLessons: 0, quizLessonsWithoutQuestions: 1, examPoolSize: 0, examQuestionsPerTry: 10, examEnabled: true })).toEqual([
      "CATEGORY_MISSING",
      "NO_LESSONS",
      "QUIZ_WITHOUT_QUESTIONS",
      "EXAM_POOL_TOO_SMALL",
    ]);
  });

  it("asks nothing of the exam pool while the exam is off (M21)", () => {
    expect(publishProblems({ ...ready, examPoolSize: 0, examEnabled: false })).toEqual([]);
  });

  it("states move draft -> published <-> unpublished only", () => {
    expect([canPublish("draft"), canPublish("unpublished"), canPublish("published")]).toEqual([true, true, false]);
    expect([canUnpublish("draft"), canUnpublish("unpublished"), canUnpublish("published")]).toEqual([false, false, true]);
  });
});

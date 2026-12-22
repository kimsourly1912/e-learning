import * as v from "valibot";
import type { QuestionInput, QuestionType } from "#shared/questions";

// Pure rules for questions: how the author's question is split into content_json (safe for a learner) and
// answer_key_json (the correct answers), and how the two are read back for the author's editor.
//
// Stored shapes. Ids never say anything about the answer:
//   - choices keep the author's order (the editor shows them as written), so their ids are random tokens; an id by
//     position would tell a learner where the author wrote each choice, even after a try shuffles them;
//   - matching's right column and ordering's items are stored shuffled, so ids by stored position are safe.
//   single, multi  content { choices: [{ id, text }] }          key { correct: [choiceId] }
//   true_false     content {}                                  key { correct: boolean }
//   fill_blank     content {}                                  key { accepted: [text] }
//   matching       content { left: [{ id, text }], right: [{ id, text }] }   key { pairs: [[leftId, rightId]] }
//   ordering       content { items: [{ id, text }] }           key { order: [itemId] }
// Matching's right column and ordering's items are stored in a random order: their stored order must never be the
// answer. Lesson quizzes (M9) and exam tries (M10) still shuffle choices again when they send them.

export interface EncodedQuestion {
  type: QuestionType;
  prompt: string;
  explanation: string | null;
  contentJson: string;
  answerKeyJson: string;
}

export interface EncodeQuestionOptions {
  input: QuestionInput;
  /** Returns the items in a random order (server/utils/random.ts `shuffled`). Tests pass a fixed one. */
  shuffle: <T>(items: readonly T[]) => T[];
  /** Returns a new random choice id (`c` + server/utils/random.ts `randomToken`). Tests pass a fixed one. */
  choiceId: () => string;
}

interface LabelledOptions {
  prefix: string;
  texts: readonly string[];
}

function labelled(options: LabelledOptions) {
  const { prefix, texts } = options;
  return texts.map((text, index) => ({ id: `${prefix}${index + 1}`, text }));
}

interface WithRandomIdsOptions {
  texts: readonly string[];
  makeId: () => string;
}

/** Gives each text a fresh id from `makeId`, drawing again on the (very unlikely) repeat of an id. */
function withRandomIds(options: WithRandomIdsOptions) {
  const { texts, makeId } = options;
  const used = new Set<string>();
  return texts.map((text) => {
    let id = makeId();
    for (let tries = 0; used.has(id); tries += 1) {
      if (tries >= 10) throw new Error("choiceId keeps returning the same id");
      id = makeId();
    }
    used.add(id);
    return { id, text };
  });
}

function emptyToNull(text: string | null) {
  return text === null || text === "" ? null : text;
}

/** Splits the author's question into the two stored JSON columns. */
export function encodeQuestion(options: EncodeQuestionOptions): EncodedQuestion {
  const { input, shuffle, choiceId } = options;
  const common = { type: input.type, prompt: input.prompt, explanation: emptyToNull(input.explanation) };
  let content: unknown;
  let key: unknown;

  switch (input.type) {
    case "single":
    case "multi": {
      const choices = withRandomIds({ texts: input.choices.map((choice) => choice.text), makeId: choiceId });
      content = { choices };
      key = { correct: choices.filter((_, index) => input.choices[index]?.correct).map((choice) => choice.id) };
      break;
    }
    case "true_false":
      content = {};
      key = { correct: input.correct };
      break;
    case "fill_blank":
      content = {};
      key = { accepted: input.acceptedAnswers };
      break;
    case "matching": {
      const left = labelled({ prefix: "l", texts: input.pairs.map((pair) => pair.left) });
      // Each right item remembers its pair, then the column is shuffled and labelled by its stored position.
      const stored = shuffle(input.pairs.map((pair, pairIndex) => ({ pairIndex, text: pair.right })));
      const right = labelled({ prefix: "r", texts: stored.map((item) => item.text) });
      const pairs = input.pairs.map((_, pairIndex) => [
        `l${pairIndex + 1}`,
        `r${stored.findIndex((item) => item.pairIndex === pairIndex) + 1}`,
      ]);
      content = { left, right };
      key = { pairs };
      break;
    }
    case "ordering": {
      // Each item remembers its correct step, then the list is shuffled and labelled by its stored position.
      const stored = shuffle(input.items.map((text, step) => ({ step, text })));
      const items = labelled({ prefix: "i", texts: stored.map((item) => item.text) });
      const order = input.items.map((_, step) => `i${stored.findIndex((item) => item.step === step) + 1}`);
      content = { items };
      key = { order };
      break;
    }
  }
  return { ...common, contentJson: JSON.stringify(content), answerKeyJson: JSON.stringify(key) };
}

// Stored shapes, checked when read back. A row that doesn't match is a server bug: decoding throws (500).
const idText = v.object({ id: v.string(), text: v.string() });
const choiceContent = v.object({ choices: v.array(idText) });
const choiceKey = v.object({ correct: v.array(v.string()) });
const trueFalseKey = v.object({ correct: v.boolean() });
const fillBlankKey = v.object({ accepted: v.array(v.string()) });
const matchingContent = v.object({ left: v.array(idText), right: v.array(idText) });
const matchingKey = v.object({ pairs: v.array(v.tuple([v.string(), v.string()])) });
const orderingContent = v.object({ items: v.array(idText) });
const orderingKey = v.object({ order: v.array(v.string()) });

/** A stored question's content_json as a learner may see it: texts with server-made ids, never an answer. */
export type QuestionContent =
  | { type: "single" | "multi"; choices: { id: string; text: string }[] }
  | { type: "true_false" | "fill_blank" }
  | { type: "matching"; left: { id: string; text: string }[]; right: { id: string; text: string }[] }
  | { type: "ordering"; items: { id: string; text: string }[] };

interface ParseQuestionContentOptions {
  type: QuestionType;
  contentJson: string;
}

/** Reads content_json. A row that doesn't match its type is a server bug: it throws (500). */
export function parseQuestionContent(options: ParseQuestionContentOptions): QuestionContent {
  const { type, contentJson } = options;
  const content: unknown = JSON.parse(contentJson);
  switch (type) {
    case "single":
    case "multi":
      return { type, choices: v.parse(choiceContent, content).choices };
    case "true_false":
    case "fill_blank":
      return { type };
    case "matching": {
      const { left, right } = v.parse(matchingContent, content);
      return { type, left, right };
    }
    case "ordering":
      return { type, items: v.parse(orderingContent, content).items };
  }
}

/** A stored question's answer_key_json. Only for grading on the server and the author's editor. */
export type AnswerKey =
  | { type: "single" | "multi"; correct: string[] }
  | { type: "true_false"; correct: boolean }
  | { type: "fill_blank"; accepted: string[] }
  | { type: "matching"; pairs: [string, string][] }
  | { type: "ordering"; order: string[] };

interface ParseAnswerKeyOptions {
  type: QuestionType;
  answerKeyJson: string;
}

/** Reads answer_key_json. A row that doesn't match its type is a server bug: it throws (500). */
export function parseAnswerKey(options: ParseAnswerKeyOptions): AnswerKey {
  const { type, answerKeyJson } = options;
  const key: unknown = JSON.parse(answerKeyJson);
  switch (type) {
    case "single":
    case "multi":
      return { type, correct: v.parse(choiceKey, key).correct };
    case "true_false":
      return { type, correct: v.parse(trueFalseKey, key).correct };
    case "fill_blank":
      return { type, accepted: v.parse(fillBlankKey, key).accepted };
    case "matching":
      return { type, pairs: v.parse(matchingKey, key).pairs };
    case "ordering":
      return { type, order: v.parse(orderingKey, key).order };
  }
}

export interface StoredQuestion {
  type: QuestionType;
  prompt: string;
  explanation: string | null;
  contentJson: string;
  answerKeyJson: string;
}

interface TextOfOptions {
  list: readonly { id: string; text: string }[];
  id: string;
}

function textOf(options: TextOfOptions) {
  const { list, id } = options;
  const found = list.find((item) => item.id === id);
  if (!found) throw new Error(`stored question refers to a missing item ${id}`);
  return found.text;
}

/** Reads a stored question back into the author's shape (the same shape the editor sends). Author only. */
export function decodeQuestion(row: StoredQuestion): QuestionInput {
  const { prompt, explanation } = row;
  const content: unknown = JSON.parse(row.contentJson);
  const key: unknown = JSON.parse(row.answerKeyJson);

  switch (row.type) {
    case "single":
    case "multi": {
      const { choices } = v.parse(choiceContent, content);
      const correctIds = v.parse(choiceKey, key).correct;
      // Every key id must name a stored choice, without repeats, and a single choice has exactly one: anything else
      // is a server bug, so it throws (500) instead of showing the author a question with no right answer.
      for (const id of correctIds) textOf({ list: choices, id });
      const correct = new Set(correctIds);
      if (correct.size !== correctIds.length) throw new Error("stored question repeats a correct choice");
      if (row.type === "single" ? correct.size !== 1 : correct.size < 1) {
        throw new Error(`stored ${row.type} question has ${correct.size} correct choices`);
      }
      return {
        type: row.type,
        prompt,
        explanation,
        choices: choices.map((choice) => ({ text: choice.text, correct: correct.has(choice.id) })),
      };
    }
    case "true_false":
      return { type: "true_false", prompt, explanation, correct: v.parse(trueFalseKey, key).correct };
    case "fill_blank":
      return { type: "fill_blank", prompt, explanation, acceptedAnswers: v.parse(fillBlankKey, key).accepted };
    case "matching": {
      const { left, right } = v.parse(matchingContent, content);
      const { pairs } = v.parse(matchingKey, key);
      return {
        type: "matching",
        prompt,
        explanation,
        pairs: pairs.map(([leftId, rightId]) => ({ left: textOf({ list: left, id: leftId }), right: textOf({ list: right, id: rightId }) })),
      };
    }
    case "ordering": {
      const { items } = v.parse(orderingContent, content);
      return { type: "ordering", prompt, explanation, items: v.parse(orderingKey, key).order.map((id) => textOf({
        list: items,
        id,
      })) };
    }
  }
}

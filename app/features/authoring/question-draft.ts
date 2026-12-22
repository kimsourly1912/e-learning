import * as v from "valibot";
import type { QuestionInput, QuestionType } from "#shared/questions";
import { questionInputSchema } from "#shared/questions";

// The question form edits one draft that holds the fields of every type, so switching type keeps what was typed.
// `toQuestionInput` picks the chosen type's fields; the server checks them again and decides.

export interface QuestionDraft {
  type: QuestionType;
  prompt: string;
  explanation: string;
  choices: { text: string; correct: boolean }[];
  correct: boolean;
  acceptedAnswers: string[];
  pairs: { left: string; right: string }[];
  items: { id: number; text: string }[];
}

export function emptyDraft(): QuestionDraft {
  return {
    type: "single",
    prompt: "",
    explanation: "",
    choices: [{ text: "", correct: true }, { text: "", correct: false }],
    correct: true,
    acceptedAnswers: [""],
    pairs: [{ left: "", right: "" }, { left: "", right: "" }],
    items: [{ id: 0, text: "" }, { id: 1, text: "" }],
  };
}

/** A draft filled from a saved question (other types' fields keep their empty defaults). */
export function draftFrom(question: QuestionInput): QuestionDraft {
  const draft: QuestionDraft = { ...emptyDraft(), type: question.type, prompt: question.prompt, explanation: question.explanation ?? "" };
  switch (question.type) {
    case "single":
    case "multi":
      draft.choices = question.choices.map((choice) => ({ ...choice }));
      break;
    case "true_false":
      draft.correct = question.correct;
      break;
    case "fill_blank":
      draft.acceptedAnswers = [...question.acceptedAnswers];
      break;
    case "matching":
      draft.pairs = question.pairs.map((pair) => ({ ...pair }));
      break;
    case "ordering":
      draft.items = question.items.map((text, id) => ({ id, text }));
      break;
  }
  return draft;
}

interface ToQuestionInputOptions {
  draft: QuestionDraft;
  withExplanation: boolean;
}

/** The chosen type's fields only. Exam questions have no explanation, so it is sent as null. */
export function toQuestionInput(input: ToQuestionInputOptions): QuestionInput {
  const { draft, ...options } = input;
  const prompt = draft.prompt;
  const explanation = options.withExplanation && draft.explanation.trim() !== "" ? draft.explanation : null;
  switch (draft.type) {
    case "single":
    case "multi":
      return { type: draft.type, prompt, explanation, choices: draft.choices };
    case "true_false":
      return { type: "true_false", prompt, explanation, correct: draft.correct };
    case "fill_blank":
      return { type: "fill_blank", prompt, explanation, acceptedAnswers: draft.acceptedAnswers };
    case "matching":
      return { type: "matching", prompt, explanation, pairs: draft.pairs };
    case "ordering":
      return { type: "ordering", prompt, explanation, items: draft.items.map(({ text }) => text) };
  }
}

/** The first problem the shared schema finds, for a message under the form; null when it looks right. */
export function firstProblem(input: QuestionInput) {
  return questionProblems(input)[0]?.message ?? null;
}

/** Maps server schema paths to the inputs and answer groups in the editor. */
export function questionProblems(input: QuestionInput) {
  const result = v.safeParse(questionInputSchema, input);
  return (result.issues ?? []).map((issue) => ({ name: v.getDotPath(issue) ?? "prompt", message: issue.message }));
}

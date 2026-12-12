import * as v from "valibot";
import { idSchema } from "#shared/courses";
import { CHOICES_MAX } from "#shared/questions";
import { QUIZ_QUESTIONS_MAX, QUIZ_TYPED_ANSWER_MAX } from "#shared/quizzes";
import { contractBase } from "./base";

// Lesson quizzes (plan M9). The learner's payload is built from content_json only: question text, choice and item
// texts with server-made ids, shuffled on every read, and never a correct answer, an explanation or the author's
// order of choices. The server grades every submit; the result says right or wrong per question with its
// explanation, never the correct answer (owner's decision, Dec 11, M9).

const itemSchema = v.object({ id: v.string(), text: v.string() });

const questionBase = {
  id: v.string(),
  /** The question's version when read. A submit for an older version is refused (409 QUIZ_CHANGED). */
  version: v.number(),
  prompt: v.string(),
};

/**
 * A question as a learner sees it, for each of the six types, with `base`'s fields added: what a lesson quiz or an exam
 * try sends. Only texts and server-made ids, never an answer.
 */
export function learnerQuestionSchema<TBase extends v.ObjectEntries>(base: TBase) {
  return v.variant("type", [
    v.object({ type: v.literal("single"), ...base, choices: v.array(itemSchema) }),
    v.object({ type: v.literal("multi"), ...base, choices: v.array(itemSchema) }),
    v.object({ type: v.literal("true_false"), ...base }),
    v.object({ type: v.literal("fill_blank"), ...base }),
    /** Pair each left item with one right item. */
    v.object({ type: v.literal("matching"), ...base, left: v.array(itemSchema), right: v.array(itemSchema) }),
    /** Put the items in the right order. */
    v.object({ type: v.literal("ordering"), ...base, items: v.array(itemSchema) }),
  ]);
}

/** One quiz question as a learner sees it. */
export const quizQuestionSchema = learnerQuestionSchema(questionBase);

export const quizViewSchema = v.object({
  lessonId: v.string(),
  questions: v.array(quizQuestionSchema),
  /** This learner passed the quiz before (the lesson is ticked). Always false in the author's preview. */
  completed: v.boolean(),
});

// Item ids are short server-made tokens ("c" + 10 characters, "l1", "r3", "i2"). The bounds only keep a request
// small; an id the question doesn't have simply grades as wrong.
const answerIdSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(32));
const answerIdsSchema = v.pipe(v.array(answerIdSchema), v.maxLength(CHOICES_MAX));

/** One answer, in the shape of its question type. */
export const quizAnswerSchema = v.variant("type", [
  v.strictObject({ type: v.literal("single"), choiceId: answerIdSchema }),
  v.strictObject({ type: v.literal("multi"), choiceIds: answerIdsSchema }),
  v.strictObject({ type: v.literal("true_false"), value: v.boolean() }),
  v.strictObject({
    type: v.literal("fill_blank"),
    text: v.pipe(v.string(), v.maxLength(QUIZ_TYPED_ANSWER_MAX, `An answer has at most ${QUIZ_TYPED_ANSWER_MAX} characters`)),
  }),
  v.strictObject({
    type: v.literal("matching"),
    /** [leftId, rightId] pairs. */
    pairs: v.pipe(v.array(v.tuple([answerIdSchema, answerIdSchema])), v.maxLength(CHOICES_MAX)),
  }),
  v.strictObject({ type: v.literal("ordering"), itemIds: answerIdsSchema }),
]);

export const quizSubmitInputSchema = v.strictObject({
  lessonId: idSchema,
  /** One entry per question of the quiz as it was read. A blank is `answer: null` and counts as wrong. */
  answers: v.pipe(
    v.array(v.strictObject({ questionId: idSchema, version: v.pipe(v.number(), v.integer(), v.minValue(1)), answer: v.nullable(quizAnswerSchema) })),
    v.minLength(1),
    v.maxLength(QUIZ_QUESTIONS_MAX),
    v.check((answers) => new Set(answers.map((entry) => entry.questionId)).size === answers.length, "A question is answered twice"),
  ),
});

export const quizQuestionResultSchema = v.object({
  questionId: v.string(),
  correct: v.boolean(),
  /** The author's explanation, shown after every try (spec "Quizzes"), or null. */
  explanation: v.nullable(v.string()),
});

export const quizResultSchema = v.object({
  passed: v.boolean(),
  /** Correct questions over all questions, rounded down. */
  scorePercent: v.number(),
  correctCount: v.number(),
  questionCount: v.number(),
  /** In the quiz's question order. */
  results: v.array(quizQuestionResultSchema),
  /** The lesson is done for this learner (this try or an earlier one passed). */
  completed: v.boolean(),
  /** False in the author's preview: graded, but nothing is saved. */
  saved: v.boolean(),
});

export const quizGetInputSchema = v.strictObject({ lessonId: idSchema });

export type QuizQuestion = v.InferOutput<typeof quizQuestionSchema>;
export type QuizView = v.InferOutput<typeof quizViewSchema>;
export type QuizAnswer = v.InferOutput<typeof quizAnswerSchema>;
export type QuizSubmitInput = v.InferOutput<typeof quizSubmitInputSchema>;
export type QuizResult = v.InferOutput<typeof quizResultSchema>;
export type QuizQuestionResult = v.InferOutput<typeof quizQuestionResultSchema>;

export const quizContract = {
  /**
   * Signed in: a visible quiz lesson's questions, with choices shuffled. Same access as the lesson page; 404
   * LESSON_NOT_FOUND otherwise. The author previews any of their quizzes.
   */
  get: contractBase.meta({ policy: "quiz.get" }).input(quizGetInputSchema).output(quizViewSchema),
  /**
   * Signed in: grades a try. Every try is saved; the first pass completes the lesson and pays 20 points once. 409
   * QUIZ_CHANGED when the quiz was edited since it was read. The author's preview is graded and saves nothing.
   */
  submit: contractBase.meta({ policy: "quiz.submit" }).input(quizSubmitInputSchema).output(quizResultSchema),
};

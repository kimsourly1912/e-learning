import * as v from "valibot";

// Quiz and exam questions, as the author writes them. The server turns this into two columns: content_json (safe
// to send to a learner) and answer_key_json (never sent before a submit). Forms use these schemas for early
// messages only; the server checks them again and decides.

export const QUESTION_TYPES = ["single", "multi", "true_false", "fill_blank", "matching", "ordering"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single: "Single choice",
  multi: "Multiple select",
  true_false: "True or false",
  fill_blank: "Fill in the blank",
  matching: "Matching",
  ordering: "Ordering",
};

export const QUESTION_POOLS = ["lesson", "exam"] as const;
export type QuestionPool = (typeof QUESTION_POOLS)[number];

// Limits (defaults picked in M5; easy to change, the database only checks the prompt).
export const QUESTION_PROMPT_MAX = 1000;
export const QUESTION_EXPLANATION_MAX = 2000;
export const CHOICE_TEXT_MAX = 300;
export const CHOICES_MIN = 2;
export const CHOICES_MAX = 8;
export const BLANK_ANSWER_MAX = 100;
export const BLANK_ANSWERS_MAX = 10;
export const PAIR_TEXT_MAX = 200;
export const ITEM_TEXT_MAX = 200;

/** Questions per exam try: at least 10 (spec), at most 100 (one minute each, so at most 100 minutes). */
export const EXAM_QUESTIONS_PER_TRY_MIN = 10;
export const EXAM_QUESTIONS_PER_TRY_MAX = 100;
/** A new course's questions per try (the courses.exam_questions_per_try column default is the same). */
export const EXAM_QUESTIONS_PER_TRY_DEFAULT = 20;
export const examQuestionsPerTrySchema = v.pipe(
  v.number("Enter a number"),
  v.integer("Use a whole number"),
  v.minValue(EXAM_QUESTIONS_PER_TRY_MIN, `At least ${EXAM_QUESTIONS_PER_TRY_MIN} questions per try`),
  v.maxValue(EXAM_QUESTIONS_PER_TRY_MAX, `At most ${EXAM_QUESTIONS_PER_TRY_MAX} questions per try`),
);

/** The pool must hold at least twice the questions per try (spec "Final exam"). */
export function examPoolMinimum(questionsPerTry: number) {
  return 2 * questionsPerTry;
}

/**
 * How two answers are compared: case ignored, spaces at the ends dropped, runs of spaces made one (plan default
 * "Fill in the blank matching"). Also keeps two choices of one question from reading the same.
 */
export function normalizeAnswerText(text: string) {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function allDifferent(texts: readonly string[]) {
  return new Set(texts.map(normalizeAnswerText)).size === texts.length;
}

interface TextSchemaOptions {
  label: string;
  max: number;
}

function textSchema(options: TextSchemaOptions) {
  const { label, max } = options;
  return v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1, `Enter ${label}`),
    v.maxLength(max, `${label[0]?.toUpperCase()}${label.slice(1)} has at most ${max} characters`),
  );
}

export const questionPromptSchema = textSchema({ label: "the question", max: QUESTION_PROMPT_MAX });

/** Shown after a lesson quiz try. Exam questions have none. Empty means none. */
export const questionExplanationSchema = v.nullable(
  v.pipe(
    v.string(),
    v.trim(),
    v.maxLength(QUESTION_EXPLANATION_MAX, `An explanation has at most ${QUESTION_EXPLANATION_MAX} characters`),
  ),
);

const choicesSchema = v.pipe(
  v.array(v.strictObject({ text: textSchema({ label: "a choice", max: CHOICE_TEXT_MAX }), correct: v.boolean() })),
  v.minLength(CHOICES_MIN, `Give at least ${CHOICES_MIN} choices`),
  v.maxLength(CHOICES_MAX, `Give at most ${CHOICES_MAX} choices`),
  v.check((choices) => allDifferent(choices.map((choice) => choice.text)), "Two choices read the same"),
);

const base = { prompt: questionPromptSchema, explanation: questionExplanationSchema };

export const questionInputSchema = v.variant("type", [
  v.strictObject({
    type: v.literal("single"),
    ...base,
    choices: v.pipe(
      choicesSchema,
      v.check((choices) => choices.filter((choice) => choice.correct).length === 1, "Mark exactly one choice correct"),
    ),
  }),
  v.strictObject({
    type: v.literal("multi"),
    ...base,
    choices: v.pipe(
      choicesSchema,
      v.check((choices) => choices.some((choice) => choice.correct), "Mark at least one choice correct"),
    ),
  }),
  v.strictObject({ type: v.literal("true_false"), ...base, correct: v.boolean() }),
  v.strictObject({
    type: v.literal("fill_blank"),
    ...base,
    acceptedAnswers: v.pipe(
      v.array(textSchema({ label: "an answer", max: BLANK_ANSWER_MAX })),
      v.minLength(1, "Give at least one accepted answer"),
      v.maxLength(BLANK_ANSWERS_MAX, `Give at most ${BLANK_ANSWERS_MAX} accepted answers`),
      v.check((answers) => allDifferent(answers), "Two accepted answers read the same"),
    ),
  }),
  v.strictObject({
    type: v.literal("matching"),
    ...base,
    pairs: v.pipe(
      v.array(v.strictObject({ left: textSchema({ label: "an item", max: PAIR_TEXT_MAX }), right: textSchema({
        label: "its match",
        max: PAIR_TEXT_MAX,
      }) })),
      v.minLength(CHOICES_MIN, `Give at least ${CHOICES_MIN} pairs`),
      v.maxLength(CHOICES_MAX, `Give at most ${CHOICES_MAX} pairs`),
      v.check((pairs) => allDifferent(pairs.map((pair) => pair.left)), "Two items on the left read the same"),
      v.check((pairs) => allDifferent(pairs.map((pair) => pair.right)), "Two items on the right read the same"),
    ),
  }),
  v.strictObject({
    type: v.literal("ordering"),
    ...base,
    /** In the correct order. */
    items: v.pipe(
      v.array(textSchema({ label: "a step", max: ITEM_TEXT_MAX })),
      v.minLength(CHOICES_MIN, `Give at least ${CHOICES_MIN} steps`),
      v.maxLength(CHOICES_MAX, `Give at most ${CHOICES_MAX} steps`),
      v.check((items) => allDifferent(items), "Two steps read the same"),
    ),
  }),
]);

export type QuestionInput = v.InferOutput<typeof questionInputSchema>;

import * as v from "valibot";
import { idSchema, slugSchema } from "#shared/courses";
import { EXAM_QUESTIONS_PER_TRY_MAX } from "#shared/questions";
import { contractBase } from "./base";
import { learnerQuestionSchema, quizAnswerSchema } from "./quiz";

// The final exam (plan M10). Every rule is decided on the server from the session: who may take it, the questions
// (fixed and copied at the start, choices shuffled), the deadline (from the server's clock), the grade and the
// certificate. The browser only says which course, which try and which answer. Questions are named by their
// position in the try; no question id, version or correct answer is ever sent.

export const EXAM_STATUSES = [
  /** Lessons are left (or the course has none): the exam is not open yet. */
  "locked",
  /** A new try can start now. */
  "ready",
  /** Three failed tries in a row: the next one opens at `retryAt`. */
  "waiting",
  /** A try is open: `openTry` holds its questions and saved answers. */
  "open",
  /** Passed. No retake (agreed). */
  "passed",
  /** The author's preview: no tries are taken or saved. */
  "preview",
] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

/** One question of an open try: its position, the copied text and lists (already shuffled), and the saved answer. */
export const examQuestionSchema = learnerQuestionSchema({
  position: v.number(),
  prompt: v.string(),
  /** The latest saved answer, or null. */
  answer: v.nullable(quizAnswerSchema),
});

export const examOpenTrySchema = v.object({
  id: v.string(),
  tryNumber: v.number(),
  startedAt: v.number(),
  /** Server time. The page counts down from it using `serverNow`, never the device clock alone. */
  deadlineAt: v.number(),
  questions: v.array(examQuestionSchema),
});

export const examSectionScoreSchema = v.object({ title: v.string(), correct: v.number(), total: v.number() });

/** The latest closed try. A failed try shows section scores, never answers (agreed). */
export const examTryResultSchema = v.object({
  tryNumber: v.number(),
  passed: v.boolean(),
  scorePercent: v.number(),
  correctCount: v.number(),
  questionCount: v.number(),
  /** "deadline": time ran out before a submit (the page was closed, or the timer ended); saved answers were graded. */
  closedBy: v.picklist(["submit", "deadline"]),
  closedAt: v.number(),
  sections: v.array(examSectionScoreSchema),
});

export const examViewSchema = v.object({
  course: v.object({ slug: v.string(), title: v.string() }),
  status: v.picklist(EXAM_STATUSES),
  /** Visible lessons left before the exam opens. */
  lessonsLeft: v.number(),
  questionsPerTry: v.number(),
  timeLimitSeconds: v.number(),
  passPercent: v.number(),
  /** The full name for the certificate; the page asks for it before the first try while it is null. */
  certificateName: v.nullable(v.string()),
  triesUsed: v.number(),
  /** Tries left before the 24-hour wait. */
  triesLeftBeforeWait: v.number(),
  /** When status is "waiting": when the next try may start (server time). */
  retryAt: v.nullable(v.number()),
  openTry: v.nullable(examOpenTrySchema),
  lastTry: v.nullable(examTryResultSchema),
  certificate: v.nullable(v.object({ id: v.string(), fullName: v.string(), issuedAt: v.number() })),
  /** Passed, but the certificate waits for this: a verified email, or lessons the author added since. */
  certificatePending: v.nullable(v.picklist(["verify_email", "finish_lessons"])),
  /** The server's clock when this view was made, so the countdown doesn't trust the device clock. */
  serverNow: v.number(),
});

export const examCourseInputSchema = v.strictObject({ courseSlug: slugSchema });

export const examSaveAnswerInputSchema = v.strictObject({
  tryId: idSchema,
  position: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(EXAM_QUESTIONS_PER_TRY_MAX)),
  /** null clears the answer (a blank counts as wrong). */
  answer: v.nullable(quizAnswerSchema),
});

export const examSaveAnswerResultSchema = v.object({ savedAt: v.number() });

export const examSubmitInputSchema = v.strictObject({ courseSlug: slugSchema, tryId: idSchema });

export type ExamQuestion = v.InferOutput<typeof examQuestionSchema>;
export type ExamOpenTry = v.InferOutput<typeof examOpenTrySchema>;
export type ExamTryResult = v.InferOutput<typeof examTryResultSchema>;
export type ExamView = v.InferOutput<typeof examViewSchema>;
export type ExamSaveAnswerInput = v.InferOutput<typeof examSaveAnswerInputSchema>;
export type ExamSubmitInput = v.InferOutput<typeof examSubmitInputSchema>;

export const examContract = {
  /**
   * Signed in: the exam page. Closes and grades an open try whose time ran out (and issues the certificate of a pass
   * whose rules now hold) before answering. 404 COURSE_NOT_FOUND for a course the learner may not open.
   */
  get: contractBase.meta({ policy: "exam.get" }).input(examCourseInputSchema).output(examViewSchema),
  /**
   * Signed in: starts a try, or returns the open one. 409 EXAM_LOCKED (lessons left), CERTIFICATE_NAME_REQUIRED,
   * EXAM_WAIT (data.retryAt), EXAM_ALREADY_PASSED, EXAM_NOT_READY (pool too small). The author can't take it.
   */
  start: contractBase.meta({ policy: "exam.start" }).input(examCourseInputSchema).output(examViewSchema),
  /** Signed in: saves one answer of the caller's open try. 409 EXAM_TRY_CLOSED after deadline + 30 seconds. */
  saveAnswer: contractBase.meta({ policy: "exam.saveAnswer" }).input(examSaveAnswerInputSchema).output(examSaveAnswerResultSchema),
  /** Signed in: grades the saved answers and closes the try; a pass issues the certificate in the same write. */
  submit: contractBase.meta({ policy: "exam.submit" }).input(examSubmitInputSchema).output(examViewSchema),
};

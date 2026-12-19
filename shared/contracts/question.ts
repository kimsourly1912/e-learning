import * as v from "valibot";
import { expectedVersionSchema, idSchema } from "#shared/courses";
import { QUESTION_POOLS, questionInputSchema } from "#shared/questions";
import { contractBase } from "./base";

// Quiz and exam pool questions, author-only. The author sees and sends the correct answers; learners never get
// this payload (their quiz and exam payloads come in M9 and M10, built from content_json only).

/** One question as the author edits it: the editor's own shape, correct answers included. */
export const questionViewSchema = v.object({
  id: v.string(),
  pool: v.picklist(QUESTION_POOLS),
  lessonId: v.nullable(v.string()),
  sectionId: v.nullable(v.string()),
  question: questionInputSchema,
  version: v.number(),
});

/** A quiz lesson's live questions in order, with the lesson version (it also covers the question order). */
export const lessonQuizViewSchema = v.object({
  lessonId: v.string(),
  lessonVersion: v.number(),
  questions: v.array(questionViewSchema),
});

/** The course's exam pool, grouped by live section, with what publishing needs. */
export const examPoolViewSchema = v.object({
  courseId: v.string(),
  courseVersion: v.number(),
  examQuestionsPerTry: v.number(),
  size: v.number(),
  minimum: v.number(),
  /** The course's exam switch (M21). Off, the pool is kept but not used and needs no minimum. */
  examEnabled: v.boolean(),
  /** A published or unpublished course with the exam on refuses a remove that takes the pool below the minimum. */
  minimumEnforced: v.boolean(),
  sections: v.array(v.object({ id: v.string(), title: v.string(), questions: v.array(questionViewSchema) })),
});

export const questionCreateInputSchema = v.variant("pool", [
  v.strictObject({ pool: v.literal("lesson"), lessonId: idSchema, question: questionInputSchema }),
  /** An exam question has no explanation (it is never shown); send null. */
  v.strictObject({ pool: v.literal("exam"), sectionId: idSchema, question: questionInputSchema }),
]);

/** The type may change. `sectionId` moves an exam question to another live section of the same course. */
export const questionUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  question: questionInputSchema,
  sectionId: v.optional(idSchema),
});

export const questionVersionInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

/** The quiz lesson's whole live question list in the new order, with the lesson version the author loaded. */
export const questionReorderInputSchema = v.strictObject({
  lessonId: idSchema,
  expectedVersion: expectedVersionSchema,
  questionIds: v.pipe(v.array(idSchema), v.minLength(1), v.maxLength(500)),
});

export type QuestionView = v.InferOutput<typeof questionViewSchema>;
export type LessonQuizView = v.InferOutput<typeof lessonQuizViewSchema>;
export type ExamPoolView = v.InferOutput<typeof examPoolViewSchema>;
export type QuestionCreateInput = v.InferOutput<typeof questionCreateInputSchema>;
export type QuestionUpdateInput = v.InferOutput<typeof questionUpdateInputSchema>;
export type QuestionVersionInput = v.InferOutput<typeof questionVersionInputSchema>;
export type QuestionReorderInput = v.InferOutput<typeof questionReorderInputSchema>;

export const questionContract = {
  listForLesson: contractBase
    .meta({ policy: "question.listForLesson" })
    .input(v.strictObject({ lessonId: idSchema }))
    .output(lessonQuizViewSchema),
  examPool: contractBase
    .meta({ policy: "question.examPool" })
    .input(v.strictObject({ courseId: idSchema }))
    .output(examPoolViewSchema),
  create: contractBase.meta({ policy: "question.create" }).input(questionCreateInputSchema).output(questionViewSchema),
  update: contractBase.meta({ policy: "question.update" }).input(questionUpdateInputSchema).output(questionViewSchema),
  remove: contractBase
    .meta({ policy: "question.remove" })
    .input(questionVersionInputSchema)
    .output(v.object({ ok: v.literal(true) })),
  reorder: contractBase.meta({ policy: "question.reorder" }).input(questionReorderInputSchema).output(lessonQuizViewSchema),
};

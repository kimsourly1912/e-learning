import * as v from "valibot";
import {
  durationSecondsSchema,
  expectedVersionSchema,
  idSchema,
  LESSON_TYPES,
  lessonImageFileSchema,
  lessonPdfFileSchema,
  lessonTitleSchema,
  videoSchema,
} from "#shared/courses";
import { contractBase } from "./base";
import { courseViewSchema } from "./course";

// Lessons, author-only. The type is chosen at creation and never changes. Document bodies are editor JSON; the
// server keeps only the nodes, marks and attributes it allows (decision 0017).

export const lessonViewSchema = v.object({
  id: v.string(),
  courseId: v.string(),
  sectionId: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  durationSeconds: v.number(),
  video: v.nullable(v.object({ source: v.picklist(["youtube", "vimeo", "stream"]), ref: v.string() })),
  /** Editor JSON (a "doc" node) for document lessons, else null. */
  documentBody: v.nullable(v.unknown()),
  pdfUrl: v.nullable(v.string()),
  version: v.number(),
});

export const lessonGetInputSchema = v.strictObject({ id: idSchema });

export const lessonCreateInputSchema = v.variant("type", [
  v.strictObject({
    type: v.literal("video"),
    sectionId: idSchema,
    title: lessonTitleSchema,
    durationSeconds: durationSecondsSchema,
    video: videoSchema,
  }),
  v.strictObject({
    type: v.literal("document"),
    sectionId: idSchema,
    title: lessonTitleSchema,
    durationSeconds: durationSecondsSchema,
  }),
  v.strictObject({
    type: v.literal("quiz"),
    sectionId: idSchema,
    title: lessonTitleSchema,
    durationSeconds: durationSecondsSchema,
  }),
]);

/**
 * Fields that don't fit the lesson's type are refused by the service (400 LESSON_FIELDS_DONT_FIT). A document that
 * adds an image no longer stored is refused with 409 IMAGE_MISSING, data `{ srcs }` (M13: unsaved uploads go after 7 days).
 */
export const lessonUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  title: lessonTitleSchema,
  durationSeconds: durationSecondsSchema,
  video: v.optional(videoSchema),
  documentBody: v.optional(v.unknown()),
});

export const lessonVersionInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

/** Moves the lesson to the end of another live section of the same course. */
export const lessonMoveInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  sectionId: idSchema,
});

/** The section's whole live lesson list in the new order, with the section version the author loaded. */
export const lessonReorderInputSchema = v.strictObject({
  sectionId: idSchema,
  expectedVersion: expectedVersionSchema,
  lessonIds: v.pipe(v.array(idSchema), v.minLength(1), v.maxLength(500)),
});

export const lessonPdfInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  file: lessonPdfFileSchema,
});

export const lessonImageInputSchema = v.strictObject({ id: idSchema, file: lessonImageFileSchema });

export type LessonView = v.InferOutput<typeof lessonViewSchema>;
export type LessonCreateInput = v.InferOutput<typeof lessonCreateInputSchema>;
export type LessonUpdateInput = v.InferOutput<typeof lessonUpdateInputSchema>;
export type LessonVersionInput = v.InferOutput<typeof lessonVersionInputSchema>;
export type LessonMoveInput = v.InferOutput<typeof lessonMoveInputSchema>;
export type LessonReorderInput = v.InferOutput<typeof lessonReorderInputSchema>;
export type LessonPdfInput = v.InferOutput<typeof lessonPdfInputSchema>;
export type LessonImageInput = v.InferOutput<typeof lessonImageInputSchema>;

export const lessonContract = {
  get: contractBase.meta({ policy: "lesson.get" }).input(lessonGetInputSchema).output(lessonViewSchema),
  create: contractBase.meta({ policy: "lesson.create" }).input(lessonCreateInputSchema).output(lessonViewSchema),
  update: contractBase.meta({ policy: "lesson.update" }).input(lessonUpdateInputSchema).output(lessonViewSchema),
  move: contractBase.meta({ policy: "lesson.move" }).input(lessonMoveInputSchema).output(courseViewSchema),
  reorder: contractBase.meta({ policy: "lesson.reorder" }).input(lessonReorderInputSchema).output(courseViewSchema),
  remove: contractBase.meta({ policy: "lesson.remove" }).input(lessonVersionInputSchema).output(courseViewSchema),
  uploadPdf: contractBase.meta({ policy: "lesson.uploadPdf" }).input(lessonPdfInputSchema).output(lessonViewSchema),
  removePdf: contractBase.meta({ policy: "lesson.removePdf" }).input(lessonVersionInputSchema).output(lessonViewSchema),
  /** Stores an image for the lesson's document and returns its URL for the editor. Changes no lesson field. */
  uploadImage: contractBase
    .meta({ policy: "lesson.uploadImage" })
    .input(lessonImageInputSchema)
    .output(v.object({ src: v.string() })),
};

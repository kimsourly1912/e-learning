import * as v from "valibot";
import {
  durationSecondsSchema,
  expectedVersionSchema,
  idSchema,
  LESSON_TYPES,
  lessonImageFileSchema,
  lessonPdfFileSchema,
  lessonTitleSchema,
  slugSchema,
  videoSchema,
} from "#shared/courses";
import { documentProblemSchema, documentTreeSchema, lessonDescriptionSchema } from "#shared/documents";
import { LESSON_FORMAT } from "#shared/documents/lesson-file";
import { contractBase } from "./base";
import { courseViewSchema, publicLessonViewSchema } from "./course";

// Lessons, author-only, except lesson.getPublic (anyone, M16). The type is chosen at creation and never changes. Document bodies are Markdown (Comark
// syntax), checked against the allowlist on every save and preview (decision 0046, shared/documents/index.ts).

export const lessonViewSchema = v.object({
  id: v.string(),
  courseId: v.string(),
  sectionId: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  /** The lesson's address in its course (M16 serves it). Set from the title at creation, unique per course. */
  slug: v.string(),
  /** True once the lesson was first public (M16): the slug can't change any more. */
  slugLocked: v.boolean(),
  /** Search snippet, up to 160 characters; empty means the first paragraph. */
  description: v.string(),
  durationSeconds: v.number(),
  video: v.nullable(v.object({ source: v.picklist(["youtube", "vimeo", "stream"]), ref: v.string() })),
  /** The stored Markdown of a document lesson (canonical form), else null. */
  documentBody: v.nullable(v.string()),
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
 * Fields that don't fit the lesson's type are refused by the service (400 LESSON_FIELDS_DONT_FIT). A document with
 * anything not on the allowlist is refused with 400 DOCUMENT_INVALID, data `{ problems }` (every problem), one over
 * 100,000 characters (or too deep or too many parts) with 400 DOCUMENT_TOO_LARGE. A document that adds an image no
 * longer stored is refused with 409 IMAGE_MISSING, data `{ srcs }` (M13: unsaved uploads go after 7 days). A slug
 * change after the lesson was first public is 409 SLUG_LOCKED; one another lesson of the course has is 409 SLUG_TAKEN.
 * Leaving `slug`, `description` or `documentBody` out keeps the stored value.
 */
export const lessonUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  title: lessonTitleSchema,
  durationSeconds: durationSecondsSchema,
  slug: v.optional(slugSchema),
  description: v.optional(lessonDescriptionSchema),
  video: v.optional(videoSchema),
  /** Markdown. */
  documentBody: v.optional(v.string()),
});

/** The author's unsaved Markdown, checked and rendered exactly as a save would (nothing is stored). */
export const lessonPreviewDocumentInputSchema = v.strictObject({ id: idSchema, documentBody: v.string() });

/** The render tree (refused parts left out) and every problem a save would be refused for (empty: it may be saved). */
export const lessonPreviewDocumentViewSchema = v.object({
  tree: documentTreeSchema,
  problems: v.array(documentProblemSchema),
});

/**
 * A document lesson as a lesson file (format lesson/v1, M18): front matter (format, title, slug, description, minutes,
 * version) and the stored body. Image paths stay as stored, so they work again only in the same lesson.
 */
export const lessonExportDocumentViewSchema = v.object({
  format: v.literal(LESSON_FORMAT),
  /** `<slug>.md`. */
  fileName: v.string(),
  /** The whole file. */
  text: v.string(),
  /** The lesson version the file holds; Import .md saves with it as expectedVersion. */
  version: v.number(),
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

export const lessonPublicInputSchema = v.strictObject({ courseSlug: slugSchema, lessonSlug: slugSchema });

/** A link to the lesson before or after this one, in outline order (`href` as in the outline). */
const lessonNeighbourSchema = v.nullable(v.object({ title: v.string(), type: v.picklist(LESSON_TYPES), href: v.string() }));

/**
 * The public page of a document lesson (M16): the visitor view, the same for everyone (decision 0023). Nothing about
 * the caller: whether they finished it, may download the PDF or see ticks comes from learn.lessonState after load.
 */
export const publicLessonPageViewSchema = v.object({
  course: v.object({ slug: v.string(), title: v.string(), coverUrl: v.nullable(v.string()) }),
  lesson: v.object({
    id: v.string(),
    slug: v.string(),
    title: v.string(),
    durationSeconds: v.number(),
    /** For the description meta tag: the lesson's own description, else the start of its text (at most 155 characters). */
    description: v.string(),
    /** The lesson has a PDF. Downloading it needs an account (document.download). */
    hasPdf: v.boolean(),
    /** The render tree (shared/documents/index.ts DocumentTree). */
    document: documentTreeSchema,
  }),
  /** The page's own address, for the canonical link: /courses/<course>/<lesson>. */
  canonicalPath: v.string(),
  /** The course outline, as on the course page. */
  sections: v.array(v.object({ title: v.string(), lessons: v.array(publicLessonViewSchema) })),
  lessonCount: v.number(),
  previous: lessonNeighbourSchema,
  next: lessonNeighbourSchema,
});

export type LessonView = v.InferOutput<typeof lessonViewSchema>;
export type LessonCreateInput = v.InferOutput<typeof lessonCreateInputSchema>;
export type LessonUpdateInput = v.InferOutput<typeof lessonUpdateInputSchema>;
export type LessonVersionInput = v.InferOutput<typeof lessonVersionInputSchema>;
export type LessonMoveInput = v.InferOutput<typeof lessonMoveInputSchema>;
export type LessonReorderInput = v.InferOutput<typeof lessonReorderInputSchema>;
export type LessonPdfInput = v.InferOutput<typeof lessonPdfInputSchema>;
export type LessonImageInput = v.InferOutput<typeof lessonImageInputSchema>;
export type LessonPreviewDocumentInput = v.InferOutput<typeof lessonPreviewDocumentInputSchema>;
export type LessonPreviewDocumentView = v.InferOutput<typeof lessonPreviewDocumentViewSchema>;
export type LessonExportDocumentView = v.InferOutput<typeof lessonExportDocumentViewSchema>;
export type LessonPublicInput = v.InferOutput<typeof lessonPublicInputSchema>;
export type PublicLessonPageView = v.InferOutput<typeof publicLessonPageViewSchema>;

export const lessonContract = {
  get: contractBase.meta({ policy: "lesson.get" }).input(lessonGetInputSchema).output(lessonViewSchema),
  create: contractBase.meta({ policy: "lesson.create" }).input(lessonCreateInputSchema).output(lessonViewSchema),
  update: contractBase.meta({ policy: "lesson.update" }).input(lessonUpdateInputSchema).output(lessonViewSchema),
  move: contractBase.meta({ policy: "lesson.move" }).input(lessonMoveInputSchema).output(courseViewSchema),
  reorder: contractBase.meta({ policy: "lesson.reorder" }).input(lessonReorderInputSchema).output(courseViewSchema),
  remove: contractBase.meta({ policy: "lesson.remove" }).input(lessonVersionInputSchema).output(courseViewSchema),
  uploadPdf: contractBase.meta({ policy: "lesson.uploadPdf" }).input(lessonPdfInputSchema).output(lessonViewSchema),
  removePdf: contractBase.meta({ policy: "lesson.removePdf" }).input(lessonVersionInputSchema).output(lessonViewSchema),
  /** Checks and renders unsaved Markdown as a save would; stores nothing. 400 DOCUMENT_TOO_LARGE past the limits. */
  previewDocument: contractBase
    .meta({ policy: "lesson.previewDocument" })
    .input(lessonPreviewDocumentInputSchema)
    .output(lessonPreviewDocumentViewSchema),
  /**
   * The document lesson as a lesson file, for Export .md (M18). Stores nothing. 404 LESSON_NOT_FOUND for a missing or
   * removed lesson, and for a video or quiz lesson (only document lessons have a file).
   */
  exportDocument: contractBase
    .meta({ policy: "lesson.exportDocument" })
    .input(lessonGetInputSchema)
    .output(lessonExportDocumentViewSchema),
  /** Stores an image for the lesson's document and returns its URL for the editor. Changes no lesson field. */
  uploadImage: contractBase
    .meta({ policy: "lesson.uploadImage" })
    .input(lessonImageInputSchema)
    .output(v.object({ src: v.string() })),
  /**
   * Anyone: a document lesson of a published course by course slug and lesson slug, for its public page (M16). 404
   * COURSE_NOT_FOUND for a missing, draft or unpublished course; 404 LESSON_NOT_FOUND for a missing, removed or hidden
   * lesson, and for a video or quiz lesson (their /courses/ address is a 302 to the player before any page renders).
   * GET, like course.getPublic, so the server-rendered page can call it.
   */
  getPublic: contractBase
    .meta({ policy: "lesson.getPublic" })
    .route({ method: "GET" })
    .input(lessonPublicInputSchema)
    .output(publicLessonPageViewSchema),
};

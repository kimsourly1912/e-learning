import * as v from "valibot";
import {
  durationSecondsSchema,
  expectedVersionSchema,
  idSchema,
  LESSON_TYPES,
  imageLinkSchema,
  photoQuerySchema,
  lessonImageFileSchema,
  lessonPdfFileSchema,
  lessonTitleSchema,
  videoSchema,
} from "#shared/courses";
import { documentProblemSchema, documentTreeSchema, lessonDescriptionSchema } from "#shared/documents";
import { LESSON_FORMAT } from "#shared/documents/lesson-file";
import { contractBase } from "./base";
import { courseViewSchema, publicLessonViewSchema } from "./course";

// Lessons, author-only, except lesson.getPublic (anyone, M16). The type is chosen at creation and never changes. Document bodies are Markdown (Comark
// syntax), checked against the allowlist on every save and preview (decision 0046, shared/documents/index.ts).

/** Where a video lesson plays from. Shared by the author's view, the public page and the player. */
export const lessonVideoSchema = v.object({ source: v.picklist(["youtube", "vimeo", "stream"]), ref: v.string() });

export const lessonViewSchema = v.object({
  id: v.string(),
  courseId: v.string(),
  sectionId: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  /** Hidden, made from the title; not an address (decision 0054). */
  slug: v.string(),
  /** Search snippet, up to 160 characters; empty means the first paragraph. */
  description: v.string(),
  durationSeconds: v.number(),
  video: v.nullable(lessonVideoSchema),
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
 * longer stored is refused with 409 IMAGE_MISSING, data `{ srcs }` (M13: unsaved uploads go after 7 days). There is no
 * slug input: the server writes the hidden slug from the title (decision 0054). Leaving `description` or `documentBody`
 * out keeps the stored value.
 */
export const lessonUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  title: lessonTitleSchema,
  durationSeconds: durationSecondsSchema,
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
 * A document lesson as a lesson file (format lesson/v1, M18): front matter (format, title, description, minutes,
 * version) and the stored body. Image paths stay as stored, so they work again only in the same lesson.
 */
export const lessonExportDocumentViewSchema = v.object({
  format: v.literal(LESSON_FORMAT),
  /** The title as a file name (`<hidden slug>.md`); not an address. */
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
export const lessonImageLinkInputSchema = v.strictObject({ id: idSchema, url: imageLinkSchema });

export const photoSearchInputSchema = v.strictObject({ query: photoQuerySchema, page: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(50)) });
const photoSearchViewSchema = v.object({
  photos: v.array(v.object({
    id: v.number(),
    /** The small preview itself, as a data: URL (the page may not load other sites' pictures). */
    preview: v.string(),
    /** The photo's address, for addImageFromLink. */
    src: v.string(),
    pageUrl: v.string(),
    photographer: v.string(),
    /** Pexels' description, a starting point for the image's own; may be empty. */
    alt: v.string(),
  })),
  nextPage: v.nullable(v.number()),
});

export const lessonPublicInputSchema = v.strictObject({ courseId: idSchema, lessonId: idSchema });

/** A link to the lesson before or after this one, in outline order (`href` as in the outline). */
const lessonNeighbourSchema = v.nullable(v.object({ title: v.string(), type: v.picklist(LESSON_TYPES), href: v.string() }));

/**
 * The public page of a lesson (M16; every type since decision 0083): the visitor view, the same for everyone (decision
 * 0023). Nothing about the caller: whether they finished it, may download the PDF or see ticks comes from
 * learn.lessonState after load. A quiz holds only what the outline shows: no question, choice, answer or count.
 */
export const publicLessonPageViewSchema = v.object({
  course: v.object({
    id: v.string(),
    title: v.string(),
    coverUrl: v.nullable(v.string()),
    /** The exam switch (M21): the outline ends with "Final exam" when on, "Certificate" when off. */
    examEnabled: v.boolean(),
  }),
  lesson: v.object({
    id: v.string(),
    type: v.picklist(LESSON_TYPES),
    title: v.string(),
    durationSeconds: v.number(),
    /**
     * For the description meta tag: the lesson's own description, else the start of a document's text (at most 155
     * characters). Empty for a video or quiz without one.
     */
    description: v.string(),
    /** The lesson has a PDF. Downloading it needs an account (document.download). */
    hasPdf: v.boolean(),
    /** A video lesson's video, else null. */
    video: v.nullable(lessonVideoSchema),
    /** A document lesson's render tree (shared/documents/index.ts DocumentTree), else null. */
    document: v.nullable(documentTreeSchema),
  }),
  /** The page's own address, for the canonical link: /courses/<course id>/<lesson id>. */
  canonicalPath: v.string(),
  /** The course outline, as on the course page. */
  sections: v.array(v.object({ title: v.string(), lessons: v.array(publicLessonViewSchema) })),
  lessonCount: v.number(),
  previous: lessonNeighbourSchema,
  next: lessonNeighbourSchema,
});

export type LessonVideo = v.InferOutput<typeof lessonVideoSchema>;
export type LessonView = v.InferOutput<typeof lessonViewSchema>;
export type LessonCreateInput = v.InferOutput<typeof lessonCreateInputSchema>;
export type LessonUpdateInput = v.InferOutput<typeof lessonUpdateInputSchema>;
export type LessonVersionInput = v.InferOutput<typeof lessonVersionInputSchema>;
export type LessonMoveInput = v.InferOutput<typeof lessonMoveInputSchema>;
export type LessonReorderInput = v.InferOutput<typeof lessonReorderInputSchema>;
export type LessonPdfInput = v.InferOutput<typeof lessonPdfInputSchema>;
export type LessonImageInput = v.InferOutput<typeof lessonImageInputSchema>;
export type LessonImageLinkInput = v.InferOutput<typeof lessonImageLinkInputSchema>;
export type PhotoSearchInput = v.InferOutput<typeof photoSearchInputSchema>;
export type PhotoSearchView = v.InferOutput<typeof photoSearchViewSchema>;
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
  /**
   * Stores an image for the lesson's document and returns its URL for the editor. Changes no lesson field. 400
   * FILE_TYPE_NOT_ALLOWED or IMAGE_TOO_MANY_PIXELS.
   */
  uploadImage: contractBase
    .meta({ policy: "lesson.uploadImage" })
    .input(lessonImageInputSchema)
    .output(v.object({ src: v.string() })),
  /**
   * Copies the picture at a link into the lesson's images, like an upload (decision 0061). 400 IMAGE_LINK_NOT_ALLOWED,
   * IMAGE_LINK_UNREACHABLE, IMAGE_LINK_TOO_LARGE, IMAGE_LINK_NOT_IMAGE or IMAGE_TOO_MANY_PIXELS.
   */
  addImageFromLink: contractBase
    .meta({ policy: "lesson.addImageFromLink" })
    .input(lessonImageLinkInputSchema)
    .output(v.object({ src: v.string() })),
  /**
   * Free photos from Pexels for the author's image box (decision 0062); stores nothing. 400 PHOTO_SEARCH_OFF (no key),
   * PHOTO_SEARCH_BUSY (Pexels' limit) or PHOTO_SEARCH_FAILED.
   */
  searchPhotos: contractBase.meta({ policy: "lesson.searchPhotos" }).input(photoSearchInputSchema).output(photoSearchViewSchema),
  /**
   * Anyone: a lesson of a published course by course id and lesson id, for its public page (M16). A quiz's questions are
   * not in it: signed-in users load them with quiz.get. 404 COURSE_NOT_FOUND for a missing, draft, unpublished or
   * taken-down course; 404 LESSON_NOT_FOUND for a missing, removed or hidden lesson and a lesson of another course.
   * GET, like course.getPublic, so the server-rendered page can call it.
   */
  getPublic: contractBase
    .meta({ policy: "lesson.getPublic" })
    .route({ method: "GET" })
    .input(lessonPublicInputSchema)
    .output(publicLessonPageViewSchema),
};

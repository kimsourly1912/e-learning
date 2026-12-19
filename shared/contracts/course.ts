import * as v from "valibot";
import {
  courseDescriptionSchema,
  courseSummarySchema,
  courseTitleSchema,
  coverFileSchema,
  expectedVersionSchema,
  idSchema,
  LESSON_TYPES,
  PUBLISH_PROBLEMS,
} from "#shared/courses";
import { examQuestionsPerTrySchema } from "#shared/questions";
import { contractBase } from "./base";

// Courses in the author area, author-only, plus the public course page (course.getPublic, M6) for anyone.
// The access type is always "free" in v1, so no input sets it.

export const COURSE_STATUSES = ["draft", "published", "unpublished"] as const;

export const courseSummaryViewSchema = v.object({
  id: v.string(),
  /** Hidden, made from the title; not an address (decision 0054). */
  slug: v.string(),
  title: v.string(),
  status: v.picklist(COURSE_STATUSES),
  categoryId: v.nullable(v.string()),
  coverUrl: v.nullable(v.string()),
  version: v.number(),
  updatedAt: v.number(),
});

export const lessonSummaryViewSchema = v.object({
  id: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  durationSeconds: v.number(),
  hasPdf: v.boolean(),
  /** Live questions of a quiz lesson; 0 for other types. */
  questionCount: v.number(),
  version: v.number(),
});

export const sectionViewSchema = v.object({
  id: v.string(),
  title: v.string(),
  version: v.number(),
  lessons: v.array(lessonSummaryViewSchema),
});

/** One course with its live sections and lessons, in order. Removed ones are left out. */
export const courseViewSchema = v.object({
  id: v.string(),
  /** Hidden, made from the title; not an address (decision 0054). */
  slug: v.string(),
  title: v.string(),
  summary: v.string(),
  description: v.string(),
  categoryId: v.nullable(v.string()),
  accessType: v.picklist(["free", "paid"]),
  status: v.picklist(COURSE_STATUSES),
  coverUrl: v.nullable(v.string()),
  /**
   * The exam switch (M21, decision 0057): on, the certificate needs a passed final exam; off, it comes from finishing
   * every visible lesson (certificate.claim) and the pool needs no minimum. New courses start with it off.
   */
  examEnabled: v.boolean(),
  examQuestionsPerTry: v.number(),
  /** Live exam pool questions in live sections. */
  examPoolSize: v.number(),
  /** 2 x examQuestionsPerTry. */
  examPoolMinimum: v.number(),
  /** Why the course can't be published yet; empty when it can. */
  publishProblems: v.array(v.picklist(PUBLISH_PROBLEMS)),
  publishedAt: v.nullable(v.number()),
  version: v.number(),
  sections: v.array(sectionViewSchema),
});

export const courseGetInputSchema = v.strictObject({ id: idSchema });

export const courseCreateInputSchema = v.strictObject({
  title: courseTitleSchema,
});

export const courseUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  title: courseTitleSchema,
  summary: courseSummarySchema,
  description: courseDescriptionSchema,
  categoryId: v.nullable(idSchema),
  /** Leave out to keep the current number. */
  examQuestionsPerTry: v.optional(examQuestionsPerTrySchema),
  /**
   * Leave out to keep the switch. Turning it on for a published or unpublished course needs a pool of at least
   * 2 x questions per try (409 EXAM_POOL_TOO_SMALL); turning it off is always allowed.
   */
  examEnabled: v.optional(v.boolean()),
});

export const courseVersionInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

export const courseCoverInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  file: coverFileSchema,
});

/** A course file (M19, course/v1): the .zip as uploaded. Its size and contents are checked by the server. */
export const courseImportInputSchema = v.strictObject({
  file: v.file("Choose a course file (.zip)."),
});

/** What an import made: the new draft's id, and notes for the author (nothing in them stops the import). */
export const courseImportOutputSchema = v.object({
  courseId: v.string(),
  notes: v.object({
    /** The category course.json names when none of the author's categories matches it (case ignored): pick one before publishing. */
    unmatchedCategory: v.nullable(v.string()),
    /** What still blocks publishing the draft, as the course view's publishProblems. */
    publishProblems: v.array(v.picklist(PUBLISH_PROBLEMS)),
    /** Files in the course file that the outline never names (ignored), so a typo in a path is easy to spot. At most 50. */
    ignoredFiles: v.array(v.string()),
    /** How many more unused files there are, left out when none. */
    moreIgnoredFiles: v.optional(v.number()),
  }),
});

/** A draft replaced from a course file (M22): which draft, at which version, and the .zip. */
export const courseReplaceFromFileInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  file: v.file("Choose a course file (.zip)."),
});

/** What a replace made: the same draft, its new version, and the import's notes. */
export const courseReplaceFromFileOutputSchema = v.object({
  courseId: v.string(),
  version: v.number(),
  notes: courseImportOutputSchema.entries.notes,
});

/** One lesson in the public outline. Never carries content, questions, files or author fields. */
export const publicLessonViewSchema = v.object({
  id: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  durationSeconds: v.number(),
  /** Only quizzes need an account (M16); videos and documents are open to visitors. */
  needsAccount: v.boolean(),
  /**
   * Where the outline links (shared/utils/lesson-pages.ts lessonHref): a document's public page
   * (/courses/<course id>/<lesson id>, a plain link search engines follow), else the player (/learn/<course id>/<lesson id>).
   */
  href: v.string(),
});

export const publicSectionViewSchema = v.object({
  title: v.string(),
  lessons: v.array(publicLessonViewSchema),
});

/**
 * A published course's page (plan M6). The outline holds live sections and lessons a learner can open: quiz lessons
 * with no live questions are left out, and so are sections left with no lessons. No question data; the only exam
 * fact is the switch (`examEnabled`).
 */
export const publicCourseViewSchema = v.object({
  id: v.string(),
  title: v.string(),
  summary: v.string(),
  description: v.string(),
  coverUrl: v.nullable(v.string()),
  category: v.object({ name: v.string(), slug: v.string() }),
  lessonCount: v.number(),
  estimatedSeconds: v.number(),
  /** The lesson "Start learning free" opens; null when the course has no lessons yet (no button then). */
  firstLessonId: v.nullable(v.string()),
  /** The exam switch (M21): the page says how the certificate is earned. Public, like the page. */
  examEnabled: v.boolean(),
  sections: v.array(publicSectionViewSchema),
});

export const coursePublicInputSchema = v.strictObject({ id: idSchema });

export type CourseSummaryView = v.InferOutput<typeof courseSummaryViewSchema>;
export type CourseView = v.InferOutput<typeof courseViewSchema>;
export type SectionView = v.InferOutput<typeof sectionViewSchema>;
export type LessonSummaryView = v.InferOutput<typeof lessonSummaryViewSchema>;
export type CourseCreateInput = v.InferOutput<typeof courseCreateInputSchema>;
export type CourseUpdateInput = v.InferOutput<typeof courseUpdateInputSchema>;
export type CourseVersionInput = v.InferOutput<typeof courseVersionInputSchema>;
export type CourseCoverInput = v.InferOutput<typeof courseCoverInputSchema>;
export type CourseImportInput = v.InferOutput<typeof courseImportInputSchema>;
export type CourseImportOutput = v.InferOutput<typeof courseImportOutputSchema>;
export type CourseReplaceFromFileInput = v.InferOutput<typeof courseReplaceFromFileInputSchema>;
export type CourseReplaceFromFileOutput = v.InferOutput<typeof courseReplaceFromFileOutputSchema>;
export type PublicCourseView = v.InferOutput<typeof publicCourseViewSchema>;
export type PublicSectionView = v.InferOutput<typeof publicSectionViewSchema>;
export type PublicLessonView = v.InferOutput<typeof publicLessonViewSchema>;

export const courseContract = {
  list: contractBase.meta({ policy: "course.list" }).output(v.array(courseSummaryViewSchema)),
  get: contractBase.meta({ policy: "course.get" }).input(courseGetInputSchema).output(courseViewSchema),
  create: contractBase.meta({ policy: "course.create" }).input(courseCreateInputSchema).output(courseViewSchema),
  update: contractBase.meta({ policy: "course.update" }).input(courseUpdateInputSchema).output(courseViewSchema),
  delete: contractBase
    .meta({ policy: "course.delete" })
    .input(courseVersionInputSchema)
    .output(v.object({ ok: v.literal(true) })),
  uploadCover: contractBase.meta({ policy: "course.uploadCover" }).input(courseCoverInputSchema).output(courseViewSchema),
  removeCover: contractBase.meta({ policy: "course.removeCover" }).input(courseVersionInputSchema).output(courseViewSchema),
  /**
   * A course file (course/v1, a .zip) as a brand-new draft (M19). Never changes an existing course. 400
   * COURSE_FILE_INVALID with `data.problems` (at most 50, each with file, place and message) and `data.moreProblems`
   * when anything in the file is wrong: nothing is saved then.
   */
  import: contractBase.meta({ policy: "course.import" }).input(courseImportInputSchema).output(courseImportOutputSchema),
  /**
   * Replaces a draft with a course file (M22, decision 0058): the course keeps its id; its details, cover, sections,
   * lessons and questions become the file's, all with new ids, and its version moves on. 400 COURSE_FILE_INVALID as
   * import; 409 COURSE_NOT_DRAFT for a published or unpublished course; 409 VERSION_CONFLICT with `currentVersion`.
   */
  replaceFromFile: contractBase
    .meta({ policy: "course.replaceFromFile" })
    .input(courseReplaceFromFileInputSchema)
    .output(courseReplaceFromFileOutputSchema),
  /** draft or unpublished -> published, if every publish rule holds (409 COURSE_NOT_READY with the problems). */
  publish: contractBase.meta({ policy: "course.publish" }).input(courseVersionInputSchema).output(courseViewSchema),
  /** published -> unpublished. Learners who started it can still finish it (from M8). */
  unpublish: contractBase.meta({ policy: "course.unpublish" }).input(courseVersionInputSchema).output(courseViewSchema),
  /**
   * Anyone: a published course by id, for its public page. 404 COURSE_NOT_FOUND for a missing, draft or
   * unpublished course. GET, like catalog.list, so server-rendered pages can call it.
   */
  getPublic: contractBase
    .meta({ policy: "course.getPublic" })
    .route({ method: "GET" })
    .input(coursePublicInputSchema)
    .output(publicCourseViewSchema),
};

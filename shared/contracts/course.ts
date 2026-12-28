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
  /** The course has a private update in progress (M23). Title and cover here are the live ones. */
  hasUpdate: v.boolean(),
  takenDown: v.boolean(),
  /** Put away by its author (decision 0086): shown in the Archived view only. */
  archived: v.boolean(),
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

/**
 * Set while the admin has taken the course down (M28, decision 0068): nobody but the author can open it, and it can't be
 * published until it is restored. Shown to its author, with the reason.
 */
export const courseTakenDownSchema = v.nullable(v.object({ at: v.number(), reason: v.string() }));

/** A course's private update (M23, decision 0059): open until published or discarded. */
export const courseUpdateInfoSchema = v.object({
  id: v.string(),
  /** Moves on with every change to the update; publish and discard send it. */
  version: v.number(),
  /** The live course version the update started from. */
  baseVersion: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

/**
 * One course with its live sections and lessons, in order. Removed ones are left out. While the course has an open
 * update (M23), every field but status, access type, published date and `liveVersion` is the update's, and `version` is
 * the update's version (send it with course-level edits); without one, a course that has left draft is shown as it is
 * live, and every edit answers 409 UPDATE_NOT_STARTED.
 */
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
  /** The version to send with course-level edits: the update's while one is open, else the course's. */
  version: v.number(),
  /** The live course's version: send it with publish, unpublish, archive, restore, delete and courseUpdate.start. */
  liveVersion: v.number(),
  /** The open update, or null (always null for a draft). */
  update: v.nullable(courseUpdateInfoSchema),
  takenDown: courseTakenDownSchema,
  /** When its author archived it, or null. An archived course is read-only: every edit answers 409 COURSE_ARCHIVED. */
  archivedAt: v.nullable(v.number()),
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

/** A course replaced from a course file (M22, M23): which course, at which version (its update's when one is open), and the .zip. */
export const courseReplaceFromFileInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  /** The open update that version belongs to, null for the course itself: each update counts its own versions. */
  expectedUpdateId: v.nullable(idSchema),
  file: v.file("Choose a course file (.zip)."),
});

/** What a replace made: the same course, its new version (its update's after M23), and the import's notes. */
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
   * Where the outline links (shared/utils/lesson-pages.ts lessonHref): the lesson's page
   * (/courses/<course id>/<lesson id>, a plain link; search engines index the readings).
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
  /** The course owner's public name (M27); null if they have none yet. Never the account's own name. */
  authorName: v.nullable(v.string()),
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
export type CourseUpdateInfo = v.InferOutput<typeof courseUpdateInfoSchema>;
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
  /**
   * For good: a draft, or an archived course no learner started. Sends `liveVersion`. 409 INVALID_STATE (any other course),
   * COURSE_TAKEN_DOWN, COURSE_HAS_LEARNERS.
   */
  delete: contractBase
    .meta({ policy: "course.delete" })
    .input(courseVersionInputSchema)
    .output(v.object({ ok: v.literal(true) })),
  /** Whether a learner ever started the course: then it can be archived but never deleted. */
  hasLearners: contractBase
    .meta({ policy: "course.hasLearners" })
    .input(courseGetInputSchema)
    .output(v.object({ hasLearners: v.boolean() })),
  /** Puts the course away and unpublishes a published one (decision 0086). Sends `liveVersion`. */
  archive: contractBase.meta({ policy: "course.archive" }).input(courseVersionInputSchema).output(courseViewSchema),
  /** Back from the archive as a draft or unpublished. Sends `liveVersion`. */
  restore: contractBase.meta({ policy: "course.restore" }).input(courseVersionInputSchema).output(courseViewSchema),
  /** 400 FILE_TYPE_NOT_ALLOWED or IMAGE_TOO_MANY_PIXELS. */
  uploadCover: contractBase.meta({ policy: "course.uploadCover" }).input(courseCoverInputSchema).output(courseViewSchema),
  removeCover: contractBase.meta({ policy: "course.removeCover" }).input(courseVersionInputSchema).output(courseViewSchema),
  /**
   * A course file (course/v1, a .zip) as a brand-new draft (M19). Never changes an existing course. 400
   * COURSE_FILE_INVALID with `data.problems` (at most 50, each with file, place and message) and `data.moreProblems`
   * when anything in the file is wrong: nothing is saved then.
   */
  import: contractBase.meta({ policy: "course.import" }).input(courseImportInputSchema).output(courseImportOutputSchema),
  /**
   * Replaces a course's content with a course file (M22, decision 0058). A draft keeps its id; its details, cover,
   * sections, lessons and questions become the file's, all with new ids, and its version moves on. A published or
   * unpublished course gets the file in its private update (M23, decision 0059), started if none is open: rows are
   * matched by title, type and prompt and keep their ids; send the update's version when one is open. 400
   * COURSE_FILE_INVALID as import; 409 VERSION_CONFLICT with `currentVersion`.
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

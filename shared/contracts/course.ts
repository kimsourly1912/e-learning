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
  slugSchema,
} from "#shared/courses";
import { EXAM_QUESTIONS_PER_TRY_MAX, EXAM_QUESTIONS_PER_TRY_MIN } from "#shared/questions";
import { contractBase } from "./base";

// Courses in the author area, author-only, plus the public course page (course.getPublic, M6) for anyone.
// The access type is always "free" in v1, so no input sets it.

export const COURSE_STATUSES = ["draft", "published", "unpublished"] as const;

export const courseSummaryViewSchema = v.object({
  id: v.string(),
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
  slug: v.string(),
  title: v.string(),
  summary: v.string(),
  description: v.string(),
  categoryId: v.nullable(v.string()),
  accessType: v.picklist(["free", "paid"]),
  status: v.picklist(COURSE_STATUSES),
  coverUrl: v.nullable(v.string()),
  examQuestionsPerTry: v.number(),
  /** Live exam pool questions in live sections. */
  examPoolSize: v.number(),
  /** 2 x examQuestionsPerTry. */
  examPoolMinimum: v.number(),
  /** Why the course can't be published yet; empty when it can. */
  publishProblems: v.array(v.picklist(PUBLISH_PROBLEMS)),
  publishedAt: v.nullable(v.number()),
  /** True once the course was first published: the slug can't change (decision 0020). */
  slugLocked: v.boolean(),
  version: v.number(),
  sections: v.array(sectionViewSchema),
});

export const courseGetInputSchema = v.strictObject({ id: idSchema });

export const courseCreateInputSchema = v.strictObject({
  title: courseTitleSchema,
  slug: slugSchema,
});

export const courseUpdateInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  title: courseTitleSchema,
  slug: slugSchema,
  summary: courseSummarySchema,
  description: courseDescriptionSchema,
  categoryId: v.nullable(idSchema),
  /** Leave out to keep the current number. */
  examQuestionsPerTry: v.optional(
    v.pipe(
      v.number(),
      v.integer("Use a whole number"),
      v.minValue(EXAM_QUESTIONS_PER_TRY_MIN, `At least ${EXAM_QUESTIONS_PER_TRY_MIN} questions per try`),
      v.maxValue(EXAM_QUESTIONS_PER_TRY_MAX, `At most ${EXAM_QUESTIONS_PER_TRY_MAX} questions per try`),
    ),
  ),
});

export const courseVersionInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

export const courseCoverInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  file: coverFileSchema,
});

/** One lesson in the public outline. Never carries content, questions, files or author fields. */
export const publicLessonViewSchema = v.object({
  id: v.string(),
  type: v.picklist(LESSON_TYPES),
  title: v.string(),
  durationSeconds: v.number(),
  /** Documents and quizzes need an account (spec "Visitors and sign-up"); videos are open to visitors. */
  needsAccount: v.boolean(),
});

export const publicSectionViewSchema = v.object({
  title: v.string(),
  lessons: v.array(publicLessonViewSchema),
});

/**
 * A published course's page (plan M6). The outline holds live sections and lessons a learner can open: quiz lessons
 * with no live questions are left out, and so are sections left with no lessons. No exam or question data.
 */
export const publicCourseViewSchema = v.object({
  slug: v.string(),
  title: v.string(),
  summary: v.string(),
  description: v.string(),
  coverUrl: v.nullable(v.string()),
  category: v.object({ name: v.string(), slug: v.string() }),
  lessonCount: v.number(),
  estimatedSeconds: v.number(),
  /** The lesson "Start learning free" opens; null when the course has no lessons yet (no button then). */
  firstLessonId: v.nullable(v.string()),
  sections: v.array(publicSectionViewSchema),
});

export const coursePublicInputSchema = v.strictObject({ slug: slugSchema });

export type CourseSummaryView = v.InferOutput<typeof courseSummaryViewSchema>;
export type CourseView = v.InferOutput<typeof courseViewSchema>;
export type SectionView = v.InferOutput<typeof sectionViewSchema>;
export type LessonSummaryView = v.InferOutput<typeof lessonSummaryViewSchema>;
export type CourseCreateInput = v.InferOutput<typeof courseCreateInputSchema>;
export type CourseUpdateInput = v.InferOutput<typeof courseUpdateInputSchema>;
export type CourseVersionInput = v.InferOutput<typeof courseVersionInputSchema>;
export type CourseCoverInput = v.InferOutput<typeof courseCoverInputSchema>;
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
  /** draft or unpublished -> published, if every publish rule holds (409 COURSE_NOT_READY with the problems). */
  publish: contractBase.meta({ policy: "course.publish" }).input(courseVersionInputSchema).output(courseViewSchema),
  /** published -> unpublished. Learners who started it can still finish it (from M8). */
  unpublish: contractBase.meta({ policy: "course.unpublish" }).input(courseVersionInputSchema).output(courseViewSchema),
  /**
   * Anyone: a published course by slug, for its public page. 404 COURSE_NOT_FOUND for a missing, draft or
   * unpublished course. GET, like catalog.list, so server-rendered pages can call it.
   */
  getPublic: contractBase
    .meta({ policy: "course.getPublic" })
    .route({ method: "GET" })
    .input(coursePublicInputSchema)
    .output(publicCourseViewSchema),
};

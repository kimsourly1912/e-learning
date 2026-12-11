import * as v from "valibot";
import {
  courseDescriptionSchema,
  courseSummarySchema,
  courseTitleSchema,
  coverFileSchema,
  expectedVersionSchema,
  idSchema,
  LESSON_TYPES,
  slugSchema,
} from "#shared/courses";
import { contractBase } from "./base";

// Courses in the author area. Every procedure here is author-only; M5 adds publish and unpublish, M6 the public
// course page (course.getPublic). The access type is always "free" in v1, so no input sets it.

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
});

export const courseVersionInputSchema = v.strictObject({ id: idSchema, expectedVersion: expectedVersionSchema });

export const courseCoverInputSchema = v.strictObject({
  id: idSchema,
  expectedVersion: expectedVersionSchema,
  file: coverFileSchema,
});

export type CourseSummaryView = v.InferOutput<typeof courseSummaryViewSchema>;
export type CourseView = v.InferOutput<typeof courseViewSchema>;
export type SectionView = v.InferOutput<typeof sectionViewSchema>;
export type LessonSummaryView = v.InferOutput<typeof lessonSummaryViewSchema>;
export type CourseCreateInput = v.InferOutput<typeof courseCreateInputSchema>;
export type CourseUpdateInput = v.InferOutput<typeof courseUpdateInputSchema>;
export type CourseVersionInput = v.InferOutput<typeof courseVersionInputSchema>;
export type CourseCoverInput = v.InferOutput<typeof courseCoverInputSchema>;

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
};

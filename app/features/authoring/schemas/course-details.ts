import * as v from "valibot";
import type { CourseView } from "#shared/contracts/course";
import { courseDescriptionSchema, courseSummarySchema, courseTitleSchema } from "#shared/courses";
import { examQuestionsPerTrySchema } from "#shared/questions";

// The course details form: its schema, and the way from a course to the form and from the form to a save.

/** The category select's value for "No category yet": a select item can't have an empty value. */
export const NO_CATEGORY = "none";

/** The same field schemas the server uses, for early messages only. */
export const courseDetailsSchema = v.object({
  title: courseTitleSchema,
  summary: courseSummarySchema,
  description: courseDescriptionSchema,
  categoryId: v.string(),
  examQuestionsPerTry: examQuestionsPerTrySchema,
});

/** What the form holds while the author types. */
export type CourseDetailsState = v.InferInput<typeof courseDetailsSchema>;
/** What the form gives once the schema has passed it. */
export type CourseDetails = v.InferOutput<typeof courseDetailsSchema>;

export function courseToDetails(course: CourseView): CourseDetailsState {
  return {
    title: course.title,
    summary: course.summary,
    description: course.description,
    categoryId: course.categoryId ?? NO_CATEGORY,
    examQuestionsPerTry: course.examQuestionsPerTry,
  };
}

/** The fields of a `course.update` call. The course id and the version are the caller's. */
export function detailsToRequest(details: CourseDetails) {
  return {
    title: details.title,
    summary: details.summary,
    description: details.description,
    examQuestionsPerTry: details.examQuestionsPerTry,
    categoryId: details.categoryId === NO_CATEGORY ? null : details.categoryId,
  };
}

import * as v from "valibot";
import { durationSecondsSchema, lessonTitleSchema, slugSchema, videoLinkSchema } from "#shared/courses";
import type { LessonType } from "#shared/courses";
import { lessonDescriptionSchema } from "#shared/documents";

// Form schemas of the author area, built from the field schemas the server uses (shared/). For early messages only:
// the server checks every field again.

/** The add-lesson fields. Only a video lesson checks its link. The length is one total in seconds (DurationInput). */
export function lessonFormSchema(type: LessonType) {
  return v.object({
    title: lessonTitleSchema,
    videoLink: type === "video" ? videoLinkSchema : v.string(),
    durationSeconds: durationSecondsSchema,
  });
}

export type LessonFormData = v.InferOutput<ReturnType<typeof lessonFormSchema>>;

/**
 * The edit-lesson fields: the add fields plus the slug and the description, which only a document checks (it is the
 * one lesson type with a public address, M16).
 */
export function lessonEditFormSchema(type: LessonType) {
  return v.object({
    title: lessonTitleSchema,
    videoLink: type === "video" ? videoLinkSchema : v.string(),
    durationSeconds: durationSecondsSchema,
    slug: type === "document" ? slugSchema : v.string(),
    description: type === "document" ? lessonDescriptionSchema : v.string(),
  });
}

export type LessonEditFormData = v.InferOutput<ReturnType<typeof lessonEditFormSchema>>;

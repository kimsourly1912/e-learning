import * as v from "valibot";
import { durationSecondsSchema, lessonTitleSchema, slugSchema, videoLinkSchema } from "#shared/courses";
import type { LessonType } from "#shared/courses";
import { lessonDescriptionSchema } from "#shared/documents";

// Form schemas of the author area, built from the field schemas the server uses (shared/). For early messages only:
// the server checks every field again.

const minutesSchema = v.pipe(v.number("Enter the minutes"), v.integer("Use whole minutes"), v.minValue(0), v.maxValue(1440));
const secondsSchema = v.pipe(v.number("Enter the seconds"), v.integer("Use whole seconds"), v.minValue(0), v.maxValue(59));

const DURATION_MESSAGE = "A lesson lasts between 1 second and 24 hours";

/** The add-lesson fields. Only a video lesson checks its link. The length shows its message under minutes. */
export function lessonFormSchema(type: LessonType) {
  return v.pipe(
    v.object({
      title: lessonTitleSchema,
      videoLink: type === "video" ? videoLinkSchema : v.string(),
      minutes: minutesSchema,
      seconds: secondsSchema,
    }),
    v.forward(v.check(({ minutes, seconds }) => v.is(durationSecondsSchema, minutes * 60 + seconds), DURATION_MESSAGE), ["minutes"]),
  );
}

export type LessonFormData = v.InferOutput<ReturnType<typeof lessonFormSchema>>;

/**
 * The edit-lesson fields: the add fields plus the slug and the description, which only a document checks (it is the
 * one lesson type with a public address, M16).
 */
export function lessonEditFormSchema(type: LessonType) {
  return v.pipe(
    v.object({
      title: lessonTitleSchema,
      videoLink: type === "video" ? videoLinkSchema : v.string(),
      minutes: minutesSchema,
      seconds: secondsSchema,
      slug: type === "document" ? slugSchema : v.string(),
      description: type === "document" ? lessonDescriptionSchema : v.string(),
    }),
    v.forward(v.check(({ minutes, seconds }) => v.is(durationSecondsSchema, minutes * 60 + seconds), DURATION_MESSAGE), ["minutes"]),
  );
}

export type LessonEditFormData = v.InferOutput<ReturnType<typeof lessonEditFormSchema>>;

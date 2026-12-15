import * as v from "valibot";
import { durationSecondsSchema, lessonTitleSchema, videoLinkSchema } from "#shared/courses";
import type { LessonType } from "#shared/courses";

// Form schemas of the author area, built from the field schemas the server uses (shared/). For early messages only:
// the server checks every field again.

const minutesSchema = v.pipe(v.number("Enter the minutes"), v.integer("Use whole minutes"), v.minValue(0), v.maxValue(1440));
const secondsSchema = v.pipe(v.number("Enter the seconds"), v.integer("Use whole seconds"), v.minValue(0), v.maxValue(59));

/** The add-lesson and edit-lesson fields. Only a video lesson checks its link. The length shows its message under minutes. */
export function lessonFormSchema(type: LessonType) {
  return v.pipe(
    v.object({
      title: lessonTitleSchema,
      videoLink: type === "video" ? videoLinkSchema : v.string(),
      minutes: minutesSchema,
      seconds: secondsSchema,
    }),
    v.forward(
      v.check(
        ({ minutes, seconds }) => v.is(durationSecondsSchema, minutes * 60 + seconds),
        "A lesson lasts between 1 second and 24 hours",
      ),
      ["minutes"],
    ),
  );
}

export type LessonFormData = v.InferOutput<ReturnType<typeof lessonFormSchema>>;

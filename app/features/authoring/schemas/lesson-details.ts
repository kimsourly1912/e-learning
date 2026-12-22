import type * as v from "valibot";
import type { LessonView } from "#shared/contracts/lesson";
import { parseVideoLink } from "#shared/courses";
import type { LessonType } from "#shared/courses";
import type { LessonEditFormData, lessonEditFormSchema } from "~/features/authoring/schemas/form-schemas";

// The lesson editor's fields: the way from a lesson to the form and from the form to a save. Their schema is
// lessonEditFormSchema (form-schemas.ts).

/** What the form holds while the author types. */
export type LessonDetailsState = v.InferInput<ReturnType<typeof lessonEditFormSchema>>;

const VIDEO_LINKS = { youtube: "https://www.youtube.com/watch?v=", vimeo: "https://vimeo.com/", stream: "" } as const;

export function lessonToDetails(lesson: LessonView): LessonDetailsState {
  return {
    title: lesson.title,
    durationSeconds: lesson.durationSeconds,
    videoLink: lesson.video ? `${VIDEO_LINKS[lesson.video.source]}${lesson.video.ref}` : "",
    description: lesson.description,
  };
}

interface LessonDetailsToRequestOptions {
  type: LessonType;
  details: LessonEditFormData;
}

/**
 * The fields of a `lesson.update` call, or null when a video's link can't be read. The video is sent only for a video and
 * the description only for a document. The lesson id, the version and a document's text are the caller's.
 */
export function lessonDetailsToRequest(options: LessonDetailsToRequestOptions) {
  const { type, details } = options;
  const { title, durationSeconds, videoLink, description } = details;
  if (type === "document") return { title, durationSeconds, description };
  if (type !== "video") return { title, durationSeconds };
  const video = parseVideoLink(videoLink);
  return video ? { title, durationSeconds, video } : null;
}

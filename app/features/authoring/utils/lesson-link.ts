import type { LessonView } from "#shared/contracts/lesson";

// What the course outline already knows about a lesson, carried in the browser history entry of the link to its page, so
// the page's placeholder has the right shape before anything loads. Looks only: the page itself goes by what the server
// answers.

export interface LessonLinkState {
  lessonType?: LessonView["type"];
  /** The course has an open update, so the page will show the update banner. */
  courseUpdate?: boolean;
}

const TYPES: readonly unknown[] = ["video", "document", "quiz"] satisfies LessonView["type"][];

/** Reads it back from a history entry's state, which can hold anything (another page's, or nothing). */
export function readLessonLink(state: unknown): LessonLinkState {
  if (typeof state !== "object" || state === null) return {};
  const { lessonType, courseUpdate } = state as Record<string, unknown>;
  return {
    ...(TYPES.includes(lessonType) ? { lessonType: lessonType as LessonView["type"] } : {}),
    courseUpdate: courseUpdate === true,
  };
}

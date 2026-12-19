import { isNull, sql } from "drizzle-orm";
import { lessons, questions, sections, updateLessons, updateQuestions, updateSections } from "#server/db/schema/courses";

// Where course content is read and written (M23, decision 0059): the live tables learners read, or the private update
// tables of a course that has left draft. Both share their columns (server/db/schema/courses.ts) and ids; only live rows
// have removed_at. The sections, lessons and questions repositories take a target, so one function serves both.

export const LIVE_CONTENT = { kind: "live", sections, lessons, questions } as const;
export const UPDATE_CONTENT = { kind: "update", sections: updateSections, lessons: updateLessons, questions: updateQuestions } as const;

export type ContentTarget = typeof LIVE_CONTENT | typeof UPDATE_CONTENT;

/** Update rows are never removed (a remove deletes them); their removed_at reads as null. */
const NEVER_REMOVED = sql<number | null>`null`;

export function sectionRemovedAt(target: ContentTarget) {
  return target.kind === "live" ? target.sections.removedAt : NEVER_REMOVED;
}

export function lessonRemovedAt(target: ContentTarget) {
  return target.kind === "live" ? target.lessons.removedAt : NEVER_REMOVED;
}

export function questionRemovedAt(target: ContentTarget) {
  return target.kind === "live" ? target.questions.removedAt : NEVER_REMOVED;
}

/** Only live (not removed) sections: a condition on live rows, nothing on update rows. */
export function sectionIsLive(target: ContentTarget) {
  return target.kind === "live" ? isNull(target.sections.removedAt) : undefined;
}

export function lessonIsLive(target: ContentTarget) {
  return target.kind === "live" ? isNull(target.lessons.removedAt) : undefined;
}

export function questionIsLive(target: ContentTarget) {
  return target.kind === "live" ? isNull(target.questions.removedAt) : undefined;
}

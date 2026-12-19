import * as v from "valibot";
import { expectedVersionSchema, idSchema, LESSON_TYPES, PUBLISH_PROBLEMS } from "#shared/courses";
import { contractBase } from "./base";
import { courseUpdateInfoSchema, courseViewSchema } from "./course";

// Private updates of a course that has left draft (M23, decision 0059), author-only. A course has at most one open
// update; learners see the live course until the author publishes it. Edits to the update go through the usual course,
// section, lesson and question procedures, which write the update while one is open.

export const courseUpdateCourseInputSchema = v.strictObject({ courseId: idSchema });

/** Start: the live course's version (CourseView.liveVersion). Publish and discard: the update's (CourseView.version). */
export const courseUpdateVersionInputSchema = v.strictObject({ courseId: idSchema, expectedVersion: expectedVersionSchema });

const sectionRefSchema = v.object({ id: v.string(), title: v.string() });
const lessonRefSchema = v.object({ id: v.string(), title: v.string(), type: v.picklist(LESSON_TYPES) });
const questionRefSchema = v.object({
  id: v.string(),
  prompt: v.string(),
  /** "lesson": a quiz question (`lessonTitle` set); "exam": in the exam pool. */
  pool: v.picklist(["lesson", "exam"]),
  lessonTitle: v.nullable(v.string()),
});

function changesOf<T extends v.GenericSchema>(item: T) {
  return v.object({
    added: v.array(item),
    /** Each with the names of the fields that changed (no text diff in v1). */
    changed: v.array(v.object({ item, fields: v.array(v.string()) })),
    removed: v.array(item),
  });
}

export const courseUpdateWarningSchema = v.object({
  /** LESSONS_ADDED: learners in progress have more to do before the exam. LESSONS_REMOVED: they lose progress on these. */
  code: v.picklist(["LESSONS_ADDED", "LESSONS_REMOVED"]),
  lessons: v.number(),
  /** Learners who started the course and haven't completed it. Publishing is still allowed. */
  learnersInProgress: v.number(),
});

/** What publishing this update would change, compared with the live course now. */
export const courseUpdateReviewSchema = v.object({
  /** The update version this review describes: send it with publish (a stale one gets 409 VERSION_CONFLICT). */
  version: v.number(),
  liveVersion: v.number(),
  /** Changed course details by field name (title, summary, description, coverKey, categoryId, examEnabled, examQuestionsPerTry). */
  courseFields: v.array(v.string()),
  sections: changesOf(sectionRefSchema),
  lessons: changesOf(lessonRefSchema),
  questions: changesOf(questionRefSchema),
  examPool: v.object({ before: v.number(), after: v.number() }),
  /** Why the update can't be published yet; empty when it can. */
  problems: v.array(v.picklist(PUBLISH_PROBLEMS)),
  warnings: v.array(courseUpdateWarningSchema),
});

export type CourseUpdateReview = v.InferOutput<typeof courseUpdateReviewSchema>;
export type CourseUpdateWarning = v.InferOutput<typeof courseUpdateWarningSchema>;

export const courseUpdateContract = {
  /**
   * Opens the course's update: a private copy of the live course (same ids) that the author edits. 409 VERSION_CONFLICT
   * when the live version is stale; 409 UPDATE_ALREADY_OPEN; 409 INVALID_STATE for a draft (edit it directly).
   */
  start: contractBase.meta({ policy: "courseUpdate.start" }).input(courseUpdateVersionInputSchema).output(courseViewSchema),
  /** The open update's id and versions. 404 UPDATE_NOT_FOUND when none is open. */
  get: contractBase.meta({ policy: "courseUpdate.get" }).input(courseUpdateCourseInputSchema).output(courseUpdateInfoSchema),
  /** What publishing would change, its problems and its warnings. 404 UPDATE_NOT_FOUND. */
  review: contractBase.meta({ policy: "courseUpdate.review" }).input(courseUpdateCourseInputSchema).output(courseUpdateReviewSchema),
  /**
   * Makes the update live in one write: ids stay, learners keep their progress, removed items are kept out of sight.
   * 409 VERSION_CONFLICT when the update or the live course changed since the review; 409 COURSE_NOT_READY with the
   * problems; 404 UPDATE_NOT_FOUND. Returns the live course.
   */
  publish: contractBase.meta({ policy: "courseUpdate.publish" }).input(courseUpdateVersionInputSchema).output(courseViewSchema),
  /** Throws the update away (the app asks to confirm first). 409 VERSION_CONFLICT; 404 UPDATE_NOT_FOUND. Returns the live course. */
  discard: contractBase.meta({ policy: "courseUpdate.discard" }).input(courseUpdateVersionInputSchema).output(courseViewSchema),
};

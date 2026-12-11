// Progress test helpers: published courses built through the real course services, and learner actors.
import type { Actor } from "#server/auth/actor";
import { publishCourse, unpublishCourse, getCourseView } from "#server/features/courses/courses.service";
import { createLesson, getLesson, removeLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { authorContext, buildPublishableCourse, singleChoice } from "#server/features/courses/tests/fixtures";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

export { errorOf } from "#server/features/courses/tests/fixtures";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Friday 11 Dec 2026, 10:00 in Cambodia. */
export const T0 = Date.parse("2026-12-11T03:00:00Z");
export const NEXT_DAY = T0 + DAY_MS;

/** The video lesson in the built course lasts this long (buildCourse in the courses fixtures). */
export const VIDEO_SECONDS = 300;

export function learnerActor(userId: string, emailVerified = true): Actor {
  return { kind: "user", userId, emailVerified, isAuthor: false };
}

export const AUTHOR: Actor = { kind: "user", userId: "author-1", emailVerified: true, isAuthor: true };
export const VISITOR: Actor = { kind: "visitor" };

export async function newLearner(db: Db, id: string, emailVerified = true) {
  await insertTestUser({ db, id, emailVerified });
  return learnerActor(id, emailVerified);
}

export interface BuiltCourse {
  slug: string;
  courseId: string;
  sectionId: string;
  videoId: string;
  documentId: string;
  /** A quiz lesson with one live question: visible, and part of the finish rule. */
  quizId: string;
  /** A quiz lesson with no questions: hidden, and not part of the finish rule (owner's rule, Dec 11). */
  emptyQuizId: string;
}

export interface BuildLearnerCourseOptions {
  /** Must be new in the database (D1 tests share one). */
  slug: string;
  /** Publish it (default true). The empty quiz is added after publishing, since publish refuses an empty quiz. */
  publish?: boolean;
}

/**
 * A course with one section: video (300 s), document, a quiz with a question and an empty quiz, plus a big enough
 * exam pool. Published unless `publish` is false.
 */
export async function buildLearnerCourse(db: Db, options: BuildLearnerCourseOptions): Promise<BuiltCourse> {
  const { slug, publish = true } = options;
  const context = authorContext(db);
  const built = await buildPublishableCourse(db, { slug });
  const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: built.sectionId, title: "Check", durationSeconds: 120 } });
  await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });
  if (publish) {
    const view = await getCourseView({ db, id: built.courseId });
    await publishCourse({ ...context, input: { id: built.courseId, expectedVersion: view.version } });
  }
  const emptyQuiz = await createLesson({ ...context, input: { type: "quiz", sectionId: built.sectionId, title: "Empty", durationSeconds: 60 } });
  return { slug, courseId: built.courseId, sectionId: built.sectionId, videoId: built.videoId, documentId: built.documentId, quizId: quiz.id, emptyQuizId: emptyQuiz.id };
}

export async function unpublish(db: Db, courseId: string) {
  const view = await getCourseView({ db, id: courseId });
  await unpublishCourse({ ...authorContext(db), input: { id: courseId, expectedVersion: view.version } });
}

/** Removes a lesson as the author does (deleted, or soft-removed once learner rows point at it). */
export async function removeLessonAsAuthor(db: Db, lessonId: string) {
  const lesson = await getLesson({ db, id: lessonId });
  await removeLesson({ ...authorContext(db), input: { id: lessonId, expectedVersion: lesson.version } });
}

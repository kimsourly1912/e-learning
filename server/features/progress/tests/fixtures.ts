// Progress test helpers: published courses built through the real course services, and learner actors.
import type { QuestionInput } from "#shared/questions";
import type { Actor } from "#server/auth/actor";
import { publishCourse, unpublishCourse, getCourseView } from "#server/features/courses/courses.service";
import { createLesson, getLesson, removeLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { courseIdOf } from "#server/features/courses/content-target.service";
import { authorContext, buildPublishableCourse, changeLiveCourse, insertEmptyLiveQuiz, singleChoice } from "#server/features/courses/tests/fixtures";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

export { errorOf } from "#server/features/courses/tests/fixtures";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Friday 11 Dec 2026, 10:00 in Cambodia. */
export const T0 = Date.parse("2026-12-11T03:00:00Z");
export const NEXT_DAY = T0 + DAY_MS;

/** The video lesson in the built course lasts this long (buildCourse in the courses fixtures). */
export const VIDEO_SECONDS = 300;

interface LearnerActorOptions {
  userId: string;
  emailVerified?: boolean;
}

export function learnerActor(options: LearnerActorOptions): Actor {
  const { userId, emailVerified = true } = options;
  return { kind: "user", userId, emailVerified, isAdmin: false, isAuthor: false };
}

export const AUTHOR: Actor = { kind: "user", userId: "author-1", emailVerified: true, isAdmin: false, isAuthor: true };
export const VISITOR: Actor = { kind: "visitor" };

interface NewLearnerOptions {
  db: Db;
  id: string;
  emailVerified?: boolean;
}

export async function newLearner(options: NewLearnerOptions) {
  const { db, id, emailVerified = true } = options;
  await insertTestUser({ db, id, emailVerified });
  return learnerActor({ userId: id, emailVerified });
}

export interface BuiltCourse {
  courseId: string;
  sectionId: string;
  videoId: string;
  documentId: string;
  /** A quiz lesson with one live question: visible, and part of the finish rule. */
  quizId: string;
}

export interface BuildLearnerCourseOptions {
  db: Db;
  /** A label for the course and its category; must be new in the database (D1 tests share one). */
  key: string;
  /** Publish it (default true). */
  publish?: boolean;
  /** The exam switch (M21). Default: on, with the pool; off, the certificate comes from certificate.claim. */
  examEnabled?: boolean;
}

/**
 * A course with one section: video (300 s), document, a quiz with a question and an empty quiz, plus a big enough
 * exam pool, the exam on unless `examEnabled` is false. Published unless `publish` is false.
 */
export async function buildLearnerCourse(options: BuildLearnerCourseOptions): Promise<BuiltCourse> {
  const { db, key, publish = true, examEnabled = true } = options;
  const context = authorContext(db);
  const built = await buildPublishableCourse({ db, key, examEnabled });
  const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: built.sectionId, title: "Check", durationSeconds: 120 } });
  await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });
  if (publish) {
    const view = await getCourseView({ db, actorId: "author-1", id: built.courseId });
    await publishCourse({ ...context, input: { id: built.courseId, expectedVersion: view.version } });
  }
  return { courseId: built.courseId, sectionId: built.sectionId, videoId: built.videoId, documentId: built.documentId, quizId: quiz.id };
}

interface AddEmptyQuizOptions {
  db: Db;
  course: BuiltCourse;
}

/**
 * Adds a quiz lesson with no questions to the course: hidden, and not part of the finish rule (owner's rule, Dec 11).
 * Publish refuses one (an update too, M23), so it goes straight into the live tables, as a course published before M23
 * may still have it. Add it last: no update of this course can be published while it is there.
 */
export async function addEmptyQuiz(options: AddEmptyQuizOptions) {
  const { db, course } = options;
  return insertEmptyLiveQuiz({ db, courseId: course.courseId, sectionId: course.sectionId });
}

interface UnpublishOptions {
  db: Db;
  courseId: string;
}

export async function unpublish(options: UnpublishOptions) {
  const { db, courseId } = options;
  const view = await getCourseView({ db, actorId: "author-1", id: courseId });
  await unpublishCourse({ ...authorContext(db), input: { id: courseId, expectedVersion: view.version } });
}

interface RemoveLessonAsAuthorOptions {
  db: Db;
  lessonId: string;
}

/**
 * Removes a lesson as the author does: in a draft directly; once the course has left draft through an update that is
 * then published (M23), which soft-removes the live lesson and keeps learner rows.
 */
export async function removeLessonAsAuthor(options: RemoveLessonAsAuthorOptions) {
  const { db, lessonId } = options;
  const { courseId } = await getLesson({ db, actorId: "author-1", id: lessonId });
  await changeLiveCourse({
    db,
    courseId,
    change: async () => {
    const lesson = await getLesson({ db, actorId: "author-1", id: lessonId });
    await removeLesson({ ...authorContext(db), input: { id: lessonId, expectedVersion: lesson.version } });
  },
  });
}

/** One question of each of the six types, each with an explanation (plan M9 "done when"). */
export const ALL_TYPE_QUESTIONS: QuestionInput[] = [
  { type: "single", prompt: "Which keyword reads rows?", explanation: "SELECT reads rows.", choices: [{ text: "SELECT", correct: true }, { text: "DROP", correct: false }, { text: "GRANT", correct: false }] },
  { type: "multi", prompt: "Which are SQL clauses?", explanation: "WHERE and ORDER BY are clauses.", choices: [{ text: "WHERE", correct: true }, { text: "ORDER BY", correct: true }, { text: "PRINT", correct: false }] },
  { type: "true_false", prompt: "A primary key may repeat.", explanation: "A primary key is unique.", correct: false },
  { type: "fill_blank", prompt: "The key that names a row is the ___ key.", explanation: "The primary key.", acceptedAnswers: ["primary"] },
  { type: "matching", prompt: "Match each command to its job.", explanation: "Insert adds, delete removes, update changes.", pairs: [{ left: "INSERT", right: "adds rows" }, { left: "DELETE", right: "removes rows" }, { left: "UPDATE", right: "changes rows" }] },
  { type: "ordering", prompt: "Order the clauses.", explanation: "SELECT, FROM, WHERE.", items: ["SELECT", "FROM", "WHERE"] },
];

interface AddAllTypesQuizOptions {
  db: Db;
  sectionId: string;
}

/** Adds a quiz lesson with one question of each type to a section of a published or draft course. */
export async function addAllTypesQuiz(options: AddAllTypesQuizOptions) {
  const { db, sectionId } = options;
  const context = authorContext(db);
  const courseId = await courseIdOf({ db, actorId: "author-1", kind: "section", id: sectionId });
  let quizId = "";
  await changeLiveCourse({
    db,
    courseId: courseId!,
    change: async () => {
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId, title: "All types", durationSeconds: 300 } });
    for (const question of ALL_TYPE_QUESTIONS) await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question } });
    quizId = quiz.id;
  },
  });
  return quizId;
}

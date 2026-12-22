// Exam test helpers: a published course (one section, video, document, quiz, a pool of 20 single-choice exam questions
// whose right choice reads "Yes", 10 per try), learners who finish its lessons, and answers built from what the
// learner sees (no key needed: every pool question's right choice is "Yes").
import { and, eq } from "drizzle-orm";
import * as v from "valibot";
import type { ExamView } from "#shared/contracts/exam";
import { profileUpdateInputSchema } from "#shared/contracts/profile";
import type { Actor } from "#server/auth/actor";
import { certificates } from "#server/db/schema/certificates";
import { examTries } from "#server/db/schema/exams";
import { pointEvents } from "#server/db/schema/points";
import { getCourseView, updateCourse } from "#server/features/courses/courses.service";
import { authorContext, changeLiveCourse } from "#server/features/courses/tests/fixtures";
import { saveExamAnswer } from "#server/features/exams/exams.service";
import { getMyProfile, updateMyProfile } from "#server/features/profiles";
import { carryOver, completeDocument } from "#server/features/progress/progress.service";
import { submitQuiz } from "#server/features/progress/quiz.service";
import { buildLearnerCourse, newLearner } from "#server/features/progress/tests/fixtures";
import { quizAnswers } from "#server/features/progress/tests/quiz-answers";
import type { Db } from "#server/utils/db";

export { AUTHOR, errorOf, learnerActor, T0 } from "#server/features/progress/tests/fixtures";
export type { BuiltCourse } from "#server/features/progress/tests/fixtures";

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
/** 10 questions per try at 60 s each. */
export const TRY_MS = 10 * MINUTE;

export async function newExamLearner(db: Db, options: { key: string; userId: string; emailVerified?: boolean; examEnabled?: boolean }) {
  const { key, userId, emailVerified = true, examEnabled = true } = options;
  const course = await buildLearnerCourse(db, { key, examEnabled });
  const learner = await newLearner(db, userId, emailVerified);
  return { course, learner, userId };
}

/** Completes every visible lesson: the video by carryover (it counts, owner's decision Dec 11), the document, the quiz. */
export async function finishLessons(db: Db, options: { actor: Actor; course: { videoId: string; documentId: string; quizId: string }; now: number }) {
  const { actor, course, now } = options;
  await carryOver({ db, actor, input: { lessonIds: [course.videoId] }, now });
  await completeDocument({ db, actor, lessonId: course.documentId, now });
  await submitQuiz({ db, actor, input: { lessonId: course.quizId, answers: await quizAnswers({ db, lessonId: course.quizId }) }, now });
}

/** Saves the name as profile.update does: through the contract's schema (normalized, Latin letters only). */
export async function setCertificateName(db: Db, options: { userId: string; name?: string; now: number }) {
  const { userId, name = "Dara Sok", now } = options;
  const profile = await getMyProfile({ db, userId, now });
  const input = v.parse(profileUpdateInputSchema, { expectedVersion: profile.version, certificateName: name });
  await updateMyProfile({ db, userId, input, now });
}

/** Saves an answer to every question of the open try: the first `right` right ("Yes"), the rest wrong ("No"). */
export async function answerTry(db: Db, options: { actor: Actor; view: ExamView; right: number; now: number }) {
  const { actor, view, right, now } = options;
  const open = view.openTry;
  if (!open) throw new Error("no open try");
  for (const question of open.questions) {
    if (question.type !== "single") throw new Error("the test pool is single choice");
    const text = question.position <= right ? "Yes" : "No";
    const choice = question.choices.find((item) => item.text === text);
    if (!choice) throw new Error(`no ${text} choice`);
    await saveExamAnswer({ db, actor, input: { tryId: open.id, position: question.position, answer: { type: "single", choiceId: choice.id } }, now });
  }
}

export async function triesOf(db: Db, userId: string) {
  return db
    .select({ tryNumber: examTries.tryNumber, status: examTries.status, closedBy: examTries.closedBy, closedAt: examTries.closedAt, scorePercent: examTries.scorePercent })
    .from(examTries)
    .where(eq(examTries.userId, userId))
    .orderBy(examTries.tryNumber)
    .all();
}

export async function certificatesOf(db: Db, userId: string) {
  return db.select().from(certificates).where(eq(certificates.userId, userId)).all();
}

export async function courseDonePoints(db: Db, userId: string) {
  return db
    .select({ points: pointEvents.points, itemKey: pointEvents.itemKey })
    .from(pointEvents)
    .where(and(eq(pointEvents.userId, userId), eq(pointEvents.reason, "course_done")))
    .all();
}

/** Turns the course's exam on or off as the author does (course.update with the version, M21). */
export async function setExamEnabled(db: Db, options: { courseId: string; examEnabled: boolean }) {
  const { courseId, examEnabled } = options;
  // Once published, through an update (M23).
  await changeLiveCourse(db, courseId, async () => {
    const view = await getCourseView({ db, actorId: "author-1", id: courseId });
    const { version, title, summary, description, categoryId } = view;
    await updateCourse({ ...authorContext(db), input: { id: courseId, expectedVersion: version, title, summary, description, categoryId, examEnabled } });
  });
  return getCourseView({ db, actorId: "author-1", id: courseId });
}

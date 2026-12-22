// Certificate test helpers: a learner who passed a course's final exam, so a real certificate row exists (made by the
// exam's own batch, as in production).
import { eq } from "drizzle-orm";
import type { Actor } from "#server/auth/actor";
import { certificates } from "#server/db/schema/certificates";
import { startExam, submitExam } from "#server/features/exams/exams.service";
import { getMyProfile } from "#server/features/profiles";
import { answerTry, finishLessons, newExamLearner, setCertificateName, T0 } from "#server/features/exams/tests/fixtures";
import { buildLearnerCourse, newLearner as newLearnerActor } from "#server/features/progress/tests/fixtures";
import type { BuiltCourse } from "#server/features/progress/tests/fixtures";
import type { Db } from "#server/utils/db";

export { AUTHOR, errorOf, learnerActor, setCertificateName as setNameOf, T0 } from "#server/features/exams/tests/fixtures";
export { VISITOR } from "#server/features/progress/tests/fixtures";

/** A signed-in actor (never a visitor), so its userId is known to the type checker. */
export type UserActor = Extract<Actor, { kind: "user" }>;

/** The author's id, as in AUTHOR. */
export const AUTHOR_ID = "author-1";

interface NewLearnerOptions {
  db: Db;
  id: string;
}

export async function newLearner(options: NewLearnerOptions) {
  const { db, id } = options;
  return (await newLearnerActor({ db, id })) as UserActor;
}

export interface PassCourseOptions {
  db: Db;
  learner: UserActor;
  course: BuiltCourse;
  /** Typed only if the learner has no certificate name yet. */
  name: string;
  now: number;
}

/** Finishes the lessons, passes the exam and returns the certificate it issued. */
export async function passCourse(options: PassCourseOptions) {
  const { db, learner, course, name, now } = options;
  await finishLessons({ db, actor: learner, course, now });
  const profile = await getMyProfile({ db, userId: learner.userId, now });
  if (profile.certificateName === null) await setCertificateName({ db, userId: learner.userId, name, now });
  const started = await startExam({ db, actor: learner, courseId: course.courseId, now });
  await answerTry({ db, actor: learner, view: started, right: 10, now: now + 1000 });
  await submitExam({ db, actor: learner, input: { courseId: course.courseId, tryId: started.openTry!.id }, now: now + 2000 });
  const [row] = await db.select().from(certificates).where(eq(certificates.courseId, course.courseId)).all();
  if (!row) throw new Error("the pass issued no certificate");
  return row;
}

export interface IssueCertificateOptions {
  db: Db;
  /** A label for the course and its category; new in the database. */
  key: string;
  userId: string;
  name?: string;
  now?: number;
}

/** A new learner and course: the learner passes it and gets a certificate. */
export async function issueCertificate(options: IssueCertificateOptions) {
  const { db, key, userId, name = "Dara Sok", now = T0 } = options;
  const { course, learner } = await newExamLearner({ db, key, userId });
  const certificate = await passCourse({ db, learner: learner as UserActor, course, name, now });
  return { course, learner: learner as UserActor, certificate };
}

/** A second course for a learner who already has a certificate. */
export async function passAnotherCourse(options: { db: Db; learner: PassCourseOptions["learner"]; key: string; now: number }) {
  const { db, learner, key, now } = options;
  const course = await buildLearnerCourse({ db, key });
  const certificate = await passCourse({ db, learner, course, name: "unused", now });
  return { course, certificate };
}

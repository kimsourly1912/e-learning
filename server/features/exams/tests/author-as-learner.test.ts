// Preview and earning are per course (M27, decision 0067): an author on another author's course is a learner like anyone,
// and on their own course only previews, whatever they do there.
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { courseProgress, lessonProgress } from "#server/db/schema/progress";
import { pointEvents } from "#server/db/schema/points";
import { claimCertificate } from "#server/features/exams/certificate-claim.service";
import { getExam, startExam, submitExam } from "#server/features/exams/exams.service";
import { getAllTimeBoard } from "#server/features/leaderboard/leaderboard.service";
import { openLesson } from "#server/features/progress/progress.service";
import { buildLearnerCourse } from "#server/features/progress/tests/fixtures";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { answerTry, AUTHOR, certificatesOf, courseDonePoints, errorOf, finishLessons, HOUR, setCertificateName, T0, triesOf } from "./fixtures";

const SECOND_AUTHOR: Actor = { kind: "user", userId: "author-2", emailVerified: true, isAdmin: true, isAuthor: true };
let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  await insertTestAuthor({ db, id: "author-2" });
});

async function studyRows(userId: string) {
  const [courses, lessons, points] = await Promise.all([
    db.select().from(courseProgress).where(eq(courseProgress.userId, userId)),
    db.select().from(lessonProgress).where(eq(lessonProgress.userId, userId)),
    db.select().from(pointEvents).where(eq(pointEvents.userId, userId)),
  ]);
  return { courses: courses.length, lessons: lessons.length, points: points.length };
}

it("a second author learns, earns, passes the exam and gets a certificate on the first author's course", async () => {
  const course = await buildLearnerCourse({ db, key: "someone-elses" });
  await openLesson({ files: createMemoryFileStore().store, db, actor: SECOND_AUTHOR, courseId: course.courseId, lessonId: course.videoId, now: T0 });
  await finishLessons({ db, actor: SECOND_AUTHOR, course, now: T0 });
  await setCertificateName({ db, userId: "author-2", now: T0 });
  const started = await startExam({ db, actor: SECOND_AUTHOR, courseId: course.courseId, now: T0 + 1000 });
  await answerTry({ db, actor: SECOND_AUTHOR, view: started, right: 10, now: T0 + 2000 });
  await submitExam({ db, actor: SECOND_AUTHOR, input: { courseId: course.courseId, tryId: started.openTry!.id }, now: T0 + 3000 });

  expect(await triesOf({ db, userId: "author-2" })).toMatchObject([{ status: "passed" }]);
  expect(await certificatesOf({ db, userId: "author-2" })).toHaveLength(1);
  expect(await courseDonePoints({ db, userId: "author-2" })).toEqual([{ points: 100, itemKey: course.courseId }]);
  expect((await studyRows("author-2")).lessons).toBe(3);
  expect((await getAllTimeBoard({ db, actor: SECOND_AUTHOR })).me).toMatchObject({ rank: 1 });
});

it("the owner's own lessons, quiz and exam on a published course save and earn nothing", async () => {
  const course = await buildLearnerCourse({ db, key: "own-course" });
  await openLesson({ files: createMemoryFileStore().store, db, actor: AUTHOR, courseId: course.courseId, lessonId: course.videoId, now: T0 });
  await finishLessons({ db, actor: AUTHOR, course, now: T0 });
  await setCertificateName({ db, userId: "author-1", now: T0 });
  expect(await getExam({ db, actor: AUTHOR, courseId: course.courseId, now: T0 })).toMatchObject({ status: "preview" });
  await errorOf(startExam({ db, actor: AUTHOR, courseId: course.courseId, now: T0 }).then(() => { throw new Error("started"); }));

  expect(await studyRows("author-1")).toEqual({ courses: 0, lessons: 0, points: 0 });
  expect(await triesOf({ db, userId: "author-1" })).toEqual([]);
  expect(await certificatesOf({ db, userId: "author-1" })).toEqual([]);
});

it("Get certificate works on another author's course and is refused on the caller's own", async () => {
  const course = await buildLearnerCourse({ db, key: "no-exam", examEnabled: false });
  for (const actor of [SECOND_AUTHOR, AUTHOR]) {
    await finishLessons({ db, actor, course, now: T0 });
    await setCertificateName({ db, userId: actor.kind === "user" ? actor.userId : "", now: T0 });
  }
  const claim = (actor: Actor) => claimCertificate({ db, actor, input: { courseId: course.courseId }, now: T0 + HOUR });
  expect(await claim(SECOND_AUTHOR)).toMatchObject({ courseTitle: "Intro to SQL" });
  expect(await errorOf(claim(AUTHOR))).toMatchObject({ code: "FORBIDDEN", status: 403 });
  expect(await certificatesOf({ db, userId: "author-1" })).toEqual([]);
});

it("another author can't open a draft, not even as an admin", async () => {
  const draft = await buildLearnerCourse({ db, key: "secret-draft", publish: false });
  const options = { files: createMemoryFileStore().store, db, courseId: draft.courseId, lessonId: draft.videoId, now: T0 };
  expect(await errorOf(openLesson({ ...options, actor: SECOND_AUTHOR }))).toMatchObject({ status: 404 });
  expect(await openLesson({ ...options, actor: AUTHOR })).toBeDefined();
});

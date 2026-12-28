// Course ownership (M27, decision 0067): every author procedure, called by a second author with the first author's ids,
// answers 404 and writes nothing. The same call by the owner never answers 404, so each input here is a real one.
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { author, POLICIES } from "#server/auth/policies";
import { createLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { createSection } from "#server/features/courses/sections.service";
import { startCourseUpdate } from "#server/features/courses/course-updates.service";
import { archiveCourse, createCourse, getCourseView, listCourses, publishCourse } from "#server/features/courses/courses.service";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { testContext } from "#server/testing/rpc";
import { insertTestAuthor, TEST_AUTHOR_ID } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { SAMPLE_MANIFEST, sampleZip } from "./course-files";
import { authorContext, buildPublishableCourse, PDF_BYTES, PNG_BYTES, singleChoice } from "./fixtures";

const OWNER: Actor = { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true };
/** Also a platform admin: that opens nobody's course. */
const OTHER: Actor = { kind: "user", userId: "author-2", emailVerified: true, isAdmin: true, isAuthor: true };

interface Ids {
  courseId: string;
  version: number;
  liveVersion: number;
  updateId: string | null;
  categoryId: string;
  sectionId: string;
  otherSectionId: string;
  videoId: string;
  documentId: string;
  quizId: string;
  questionId: string;
}

const png = () => new File([PNG_BYTES], "a.png", { type: "image/png" });
const pdf = () => new File([PDF_BYTES], "a.pdf", { type: "application/pdf" });
const zip = () => new File([sampleZip(SAMPLE_MANIFEST)], "course.zip", { type: "application/zip" });

/** One valid call per author procedure that names a course, section, lesson or question. */
const CALLS: Record<string, (ids: Ids) => unknown> = {
  "course.get": (ids) => ({ id: ids.courseId }),
  "course.update": (ids) => ({ id: ids.courseId, expectedVersion: ids.version, title: "Taken", summary: "", description: "", categoryId: ids.categoryId }),
  "course.delete": (ids) => ({ id: ids.courseId, expectedVersion: ids.liveVersion }),
  "course.hasLearners": (ids) => ({ id: ids.courseId }),
  "course.archive": (ids) => ({ id: ids.courseId, expectedVersion: ids.liveVersion }),
  "course.restore": (ids) => ({ id: ids.courseId, expectedVersion: ids.liveVersion }),
  "course.uploadCover": (ids) => ({ id: ids.courseId, expectedVersion: ids.version, file: png() }),
  "course.removeCover": (ids) => ({ id: ids.courseId, expectedVersion: ids.version }),
  "course.replaceFromFile": (ids) => ({ id: ids.courseId, expectedVersion: ids.version, expectedUpdateId: ids.updateId, file: zip() }),
  "course.publish": (ids) => ({ id: ids.courseId, expectedVersion: ids.liveVersion }),
  "course.unpublish": (ids) => ({ id: ids.courseId, expectedVersion: ids.liveVersion }),
  "courseUpdate.start": (ids) => ({ courseId: ids.courseId, expectedVersion: ids.liveVersion }),
  "courseUpdate.get": (ids) => ({ courseId: ids.courseId }),
  "courseUpdate.review": (ids) => ({ courseId: ids.courseId }),
  "courseUpdate.publish": (ids) => ({ courseId: ids.courseId, expectedVersion: ids.version }),
  "courseUpdate.discard": (ids) => ({ courseId: ids.courseId, expectedVersion: ids.version }),
  "section.create": (ids) => ({ courseId: ids.courseId, title: "Mine" }),
  "section.update": (ids) => ({ id: ids.sectionId, expectedVersion: 1, title: "Mine" }),
  "section.remove": (ids) => ({ id: ids.sectionId, expectedVersion: 1 }),
  "section.reorder": (ids) => ({ courseId: ids.courseId, expectedVersion: ids.version, sectionIds: [ids.otherSectionId, ids.sectionId] }),
  "section.arrange": (ids) => ({
    courseId: ids.courseId,
    expectedVersion: ids.version,
    sections: [{ id: ids.sectionId, lessonIds: [ids.quizId, ids.documentId, ids.videoId] }, { id: ids.otherSectionId, lessonIds: [] }],
  }),
  "lesson.get": (ids) => ({ id: ids.documentId }),
  "lesson.create": (ids) => ({ type: "document", sectionId: ids.sectionId, title: "Mine", durationSeconds: 60 }),
  "lesson.update": (ids) => ({ id: ids.documentId, expectedVersion: 1, title: "Mine", durationSeconds: 60 }),
  "lesson.move": (ids) => ({ id: ids.documentId, expectedVersion: 1, sectionId: ids.otherSectionId }),
  "lesson.reorder": (ids) => ({ sectionId: ids.sectionId, expectedVersion: 1, lessonIds: [ids.quizId, ids.documentId, ids.videoId] }),
  "lesson.remove": (ids) => ({ id: ids.documentId, expectedVersion: 1 }),
  "lesson.uploadPdf": (ids) => ({ id: ids.documentId, expectedVersion: 1, file: pdf() }),
  "lesson.removePdf": (ids) => ({ id: ids.documentId, expectedVersion: 1 }),
  "lesson.uploadImage": (ids) => ({ id: ids.documentId, file: png() }),
  "lesson.addImageFromLink": (ids) => ({ id: ids.documentId, url: "https://images.example.com/a.png" }),
  "lesson.previewDocument": (ids) => ({ id: ids.documentId, documentBody: "## Hi\n" }),
  "lesson.exportDocument": (ids) => ({ id: ids.documentId }),
  "question.listForLesson": (ids) => ({ lessonId: ids.quizId }),
  "question.examPool": (ids) => ({ courseId: ids.courseId }),
  "question.create": (ids) => ({ pool: "lesson", lessonId: ids.quizId, question: singleChoice({ n: 99 }) }),
  "question.update": (ids) => ({ id: ids.questionId, expectedVersion: 1, question: singleChoice({ n: 98 }) }),
  "question.remove": (ids) => ({ id: ids.questionId, expectedVersion: 1 }),
  "question.reorder": (ids) => ({ lessonId: ids.quizId, expectedVersion: 1, questionIds: [ids.questionId] }),
};

/** Author procedures that take no course content id, with why none is needed (or where theirs is tested). */
const NO_COURSE_ID = [
  "course.list", // Own courses only: tested below.
  "course.create", // Makes the caller's own.
  "course.import", // Makes the caller's own.
  "lesson.searchPhotos", // Asks Pexels, reads no course.
  "stats.overview", // Own courses only: stats.service.test.ts.
  "apiKey.list", "apiKey.create", "apiKey.revoke", // The caller's own keys: api-keys.rpc.test.ts.
  "authorProfile.get", "authorProfile.update", // The caller's own profile.
  "deviceGrant.lookup", "deviceGrant.deny", // Take a code, no course.
  "deviceGrant.approve", // Needs a waiting code first: server/http/tests/device-api.test.ts.
];

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  await insertTestAuthor({ db, id: "author-2" });
});

/** The first author's course: a draft, or published with an open update. */
async function victimCourse(state: "draft" | "live"): Promise<Ids> {
  const context = authorContext(db);
  const course = await buildPublishableCourse({ db });
  const { courseId, sectionId } = course;
  const withSection = await createSection({ ...context, input: { courseId, title: "Second" } });
  const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId, title: "Quiz", durationSeconds: 60 } });
  const question = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });
  if (state === "live") {
    const { version } = await getCourseView({ ...context, id: courseId });
    const published = await publishCourse({ ...context, input: { id: courseId, expectedVersion: version } });
    await startCourseUpdate({ ...context, input: { courseId, expectedVersion: published.liveVersion } });
  }
  const { version, liveVersion, update } = await getCourseView({ ...context, id: courseId });
  const { categoryId, videoId, documentId } = course;
  return {
    courseId, version, liveVersion, updateId: update?.id ?? null, categoryId, sectionId, otherSectionId: withSection.sections[1]!.id, videoId, documentId, quizId: quiz.id, questionId: question.id,
  };
}

interface CallOptions {
  name: string;
  actor: Actor;
  input: unknown;
  files?: ReturnType<typeof createMemoryFileStore>;
}

/** Calls a procedure as the app does, files included. Returns the error's status and code, or 200. */
async function call(options: CallOptions) {
  const { name, actor, input, files = createMemoryFileStore() } = options;
  const handler = createRpcHandler({ router, policies: POLICIES });
  const link = new RPCLink({
    url: "http://localhost/rpc",
    fetch: async (request) => {
      const { response } = await handler.handle(request as Request, { prefix: "/rpc", context: testContext({ db, actor, files: files.store }) });
      return response ?? new Response(null, { status: 404 });
    },
  });
  const [feature, procedure] = name.split(".") as [string, string];
  const client = createORPCClient(link) as unknown as Record<string, Record<string, (input: unknown) => Promise<unknown>>>;
  try {
    await client[feature]![procedure]!(input);
    return { status: 200, code: "OK" };
  } catch (error) {
    const { status, code } = error as { status?: number; code?: string };
    return { status, code };
  }
}

/** Every row of every table, to prove nothing was written. */
async function everything() {
  const tables = await db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`);
  return Promise.all(tables.map(async ({ name }) => [name, await db.all(sql.raw(`select * from "${name}"`))]));
}

describe("another author's course", () => {
  it("covers every author procedure: a new one must join CALLS, or say why it takes no course id", () => {
    const names = Object.entries(POLICIES).filter(([, check]) => check === author).map(([name]) => name);
    expect([...Object.keys(CALLS), ...NO_COURSE_ID].sort()).toEqual(names.sort());
  });

  it.each(["draft", "live"] as const)("answers 404 to every call on a %s course and writes nothing", async (state) => {
    const ids = await victimCourse(state);
    const before = await everything();
    const files = createMemoryFileStore();
    for (const [name, input] of Object.entries(CALLS)) {
      const result = await call({ name, actor: OTHER, input: input(ids), files });
      expect([name, result.status]).toEqual([name, 404]);
      expect(result.code, name).toMatch(/^(COURSE|SECTION|LESSON|QUESTION)_NOT_FOUND$/);
    }
    expect(await everything()).toEqual(before);
    expect(files.files.size).toBe(0);
  });

  it("gives the same answer as an id that doesn't exist", async () => {
    const ids = await victimCourse("draft");
    const missing = Object.fromEntries(Object.keys(ids).map((key) => [key, crypto.randomUUID()]));
    const unknown = { ...missing, version: ids.version, liveVersion: ids.liveVersion } as unknown as Ids;
    for (const [name, input] of Object.entries(CALLS)) {
      expect([name, await call({ name, actor: OTHER, input: input(ids) })]).toEqual([name, await call({
        name,
        actor: OTHER,
        input: input(unknown),
      })]);
    }
  });

  it("never answers the owner 404 to the same calls", async () => {
    const reads = ["course.get", "course.hasLearners", "courseUpdate.get", "courseUpdate.review", "lesson.get", "question.listForLesson", "question.examPool", "lesson.exportDocument", "lesson.previewDocument"];
    const ids = await victimCourse("live");
    for (const name of reads) expect([name, (await call({ name, actor: OWNER, input: CALLS[name]!(ids) })).status]).toEqual([name, 200]);
    // Writes change versions and remove things, so they run on the open update from the least to the most destructive;
    // a stale version or a wrong state (409) still proves that the owner's id was found.
    const writes = Object.keys(CALLS).filter((name) => !reads.includes(name) && !/remove|delete|discard|publish|replace|archive|restore/i.test(name));
    const last = Object.keys(CALLS).filter((name) => !reads.includes(name) && !writes.includes(name));
    for (const name of [...writes, ...last.filter((item) => !/\.(remove|delete|discard)$|replace|courseUpdate/.test(item))]) {
      expect([name, (await call({ name, actor: OWNER, input: CALLS[name]!(ids) })).status]).not.toEqual([name, 404]);
    }
  });

  it("can't be a target: an author can't move their own lesson, or point their question, into it", async () => {
    const ids = await victimCourse("draft");
    const mine = { ...authorContext(db), actorId: "author-2" };
    const course = await buildOwn(mine);
    const before = await everything();
    expect(await call({
      name: "lesson.move",
      actor: OTHER,
      input: { id: course.quizId, expectedVersion: 1, sectionId: ids.sectionId },
    })).toMatchObject({ status: 404 });
    expect((await call({
      name: "question.update",
      actor: OTHER,
      input: { id: course.examQuestionId, expectedVersion: 1, question: singleChoice({ n: 5 }), sectionId: ids.sectionId },
    })).status).toBe(404);
    expect((await call({
      name: "section.arrange",
      actor: OTHER,
      input: { courseId: course.courseId, expectedVersion: course.version, sections: [{ id: course.sectionId, lessonIds: [ids.documentId, course.quizId] }] },
    })).status).toBeGreaterThanOrEqual(400);
    expect(await everything()).toEqual(before);
  });

  it.each(["draft", "live"] as const)("is read-only for its owner while archived: every edit of a %s course is 409 COURSE_ARCHIVED (decision 0086)", async (state) => {
    const ids = await victimCourse(state);
    await archiveCourse({ ...authorContext(db), input: { id: ids.courseId, expectedVersion: ids.liveVersion } });
    const { version, liveVersion } = await getCourseView({ db, actorId: TEST_AUTHOR_ID, id: ids.courseId });
    const files = createMemoryFileStore();
    const before = await everything();
    // Reads still work; restore and delete are what an archived course is for; the last two have nothing to undo.
    const notEdits = ["course.get", "course.hasLearners", "courseUpdate.get", "courseUpdate.review", "lesson.get", "lesson.previewDocument", "lesson.exportDocument", "question.listForLesson", "question.examPool", "course.restore", "course.delete", "course.archive", "course.unpublish"];
    for (const name of Object.keys(CALLS).filter((item) => !notEdits.includes(item))) {
      expect([name, await call({ name, actor: OWNER, input: CALLS[name]!({ ...ids, version, liveVersion }), files })]).toEqual([name, { status: 409, code: "COURSE_ARCHIVED" }]);
    }
    for (const name of ["course.archive", "course.unpublish"]) {
      expect([name, await call({ name, actor: OWNER, input: CALLS[name]!({ ...ids, version, liveVersion }) })]).toEqual([name, { status: 409, code: "INVALID_STATE" }]);
    }
    expect(await everything()).toEqual(before);
    expect(files.files.size).toBe(0);
  });

  it("is not in the other author's list", async () => {
    const ids = await victimCourse("draft");
    expect(await listCourses({ db, actorId: "author-2" })).toEqual([]);
    expect((await listCourses({ db, actorId: TEST_AUTHOR_ID })).map((course) => course.id)).toEqual([ids.courseId]);
  });
});

async function buildOwn(context: ReturnType<typeof authorContext>) {
  const course = await createCourse({ ...context, input: { title: "Mine" } });
  const { sections } = await createSection({ ...context, input: { courseId: course.id, title: "Mine" } });
  const sectionId = sections[0]!.id;
  const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId, title: "Quiz", durationSeconds: 60 } });
  const examQuestion = await createQuestion({ ...context, input: { pool: "exam", sectionId, question: singleChoice({ n: 4 }) } });
  const { version } = await getCourseView({ ...context, id: course.id });
  return { courseId: course.id, sectionId, quizId: quiz.id, examQuestionId: examQuestion.id, version };
}

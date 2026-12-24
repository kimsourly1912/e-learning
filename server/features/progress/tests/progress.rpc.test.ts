import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { inferRPCMethodFromContractRouter } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import { beforeEach, describe, expect, it } from "vitest";
import { contract } from "#shared/contracts";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { getLesson, uploadLessonPdf } from "#server/features/courses/lessons.service";
import { PDF_BYTES, authorContext, changeLiveCourse, fileOf } from "#server/features/courses/tests/fixtures";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import { callRpc, testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { AUTHOR, buildLearnerCourse, errorOf, newLearner, unpublish, VISITOR } from "./fixtures";
import type { BuiltCourse } from "./fixtures";
import { quizAnswers } from "./quiz-answers";

// The player and progress procedures through the real router, policies and the app's own client setup.

let db: Db;
let files: FileStore;
let course: BuiltCourse;

const handler = createRpcHandler({ router, policies: POLICIES });

function clientAs(actor: Actor) {
  const link = new RPCLink({
    url: "http://localhost/rpc",
    method: inferRPCMethodFromContractRouter(contract),
    fetch: async (request) => {
      const { response } = await handler.handle(request as Request, { prefix: "/rpc", context: testContext({ db, actor, files }) });
      return response ?? new Response(null, { status: 404 });
    },
  });
  return createORPCClient<ContractRouterClient<typeof contract>>(link);
}

async function attachPdf(lessonId: string) {
  await changeLiveCourse({
    db,
    courseId: course.courseId,
    change: async () => {
    const lesson = await getLesson({ db, actorId: "author-1", id: lessonId });
    await uploadLessonPdf({ ...authorContext(db), files, input: { id: lessonId, expectedVersion: lesson.version, file: fileOf({
      bytes: PDF_BYTES,
      name: "notes.pdf",
      type: "application/pdf",
    }) } });
  },
  });
}

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  files = createMemoryFileStore().store;
  course = await buildLearnerCourse({ db, key: "rpc-course" });
});

describe("progress procedures", () => {
  it("refuse a visitor with 401 on every progress, My learning and document call, before reading input", async () => {
    for (const path of ["progress/heartbeat", "progress/completeDocument", "progress/carryover", "learn/myLearning", "learn/lessonState", "document/download"]) {
      const result = await callRpc({ handler, context: testContext({ db }), path, input: { lessonId: "not-an-id" } });
      expect([path, result.status, result.body.code]).toEqual([path, 401, "UNAUTHENTICATED"]);
    }
  });

  it("let a visitor open a video and a document lesson (M16) but not the document's PDF", async () => {
    const rpc = clientAs(VISITOR);
    const video = await rpc.learn.openLesson({ courseId: course.courseId, lessonId: course.videoId });
    expect(video).toMatchObject({ mode: "visitor", lesson: { type: "video", locked: false, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } });
    const document = await rpc.learn.openLesson({ courseId: course.courseId, lessonId: course.documentId });
    expect(document.lesson).toMatchObject({ locked: false, document: { format: 2 }, hasPdf: false });
    expect(await errorOf(rpc.document.download({ courseId: course.courseId, lessonId: course.documentId }))).toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
  });

  it("refuse a client-sent user id or position beyond a day (strict input)", async () => {
    const learner = await newLearner({ db, id: "strict" });
    const rpc = clientAs(learner);
    const withUser = { lessonId: course.videoId, positionSeconds: 1, userId: "someone-else" } as unknown as { lessonId: string; positionSeconds: number };
    expect(await errorOf(rpc.progress.heartbeat(withUser))).toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
    expect(await errorOf(rpc.progress.heartbeat({ lessonId: course.videoId, positionSeconds: 86_401 }))).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await errorOf(rpc.progress.carryover({ lessonIds: Array.from({ length: 51 }, () => course.videoId) }))).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("let a learner save progress and read only their own My learning", async () => {
    const learner = await newLearner({ db, id: "saver" });
    const rpc = clientAs(learner);
    await rpc.learn.openLesson({ courseId: course.courseId, lessonId: course.documentId });
    expect(await rpc.progress.completeDocument({ lessonId: course.documentId })).toEqual({ completed: true, saved: true });
    expect((await rpc.learn.myLearning()).inProgress).toMatchObject([{ id: course.courseId, completedCount: 1 }]);

    const other = clientAs(await newLearner({ db, id: "other" }));
    expect(await other.learn.myLearning()).toMatchObject({ inProgress: [], finished: [], points: { totalPoints: 0, badges: [] } });
  });
});

describe("document.download", () => {
  it("streams the PDF through the Worker to a signed-in learner", async () => {
    await attachPdf(course.documentId);
    const rpc = clientAs(await newLearner({ db, id: "reader" }));
    const page = await rpc.learn.openLesson({ courseId: course.courseId, lessonId: course.documentId });
    expect(page.lesson.hasPdf).toBe(true);

    const file = await rpc.document.download({ courseId: course.courseId, lessonId: course.documentId });
    expect(file).toBeInstanceOf(Blob);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF_BYTES);
    expect(file.type).toBe("application/pdf");
  });

  it("is 404 for a lesson without a PDF, and for an unpublished course the learner never started", async () => {
    const rpc = clientAs(await newLearner({ db, id: "reader" }));
    expect(await errorOf(rpc.document.download({ courseId: course.courseId, lessonId: course.documentId }))).toMatchObject({ code: "PDF_NOT_FOUND", status: 404 });
    // A video lesson is not a document: no PDF.
    expect(await errorOf(rpc.document.download({ courseId: course.courseId, lessonId: course.videoId }))).toMatchObject({ code: "PDF_NOT_FOUND" });

    await attachPdf(course.documentId);
    await unpublish({ db, courseId: course.courseId });
    expect(await errorOf(rpc.document.download({ courseId: course.courseId, lessonId: course.documentId }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    // The author still previews it.
    const asAuthor = clientAs(AUTHOR);
    expect(await asAuthor.document.download({ courseId: course.courseId, lessonId: course.documentId })).toBeInstanceOf(Blob);
  });
});

describe("quiz procedures", () => {
  it("refuse a visitor with 401 before reading input", async () => {
    for (const path of ["quiz/get", "quiz/submit"]) {
      const result = await callRpc({ handler, context: testContext({ db }), path, input: { lessonId: "not-an-id" } });
      expect([path, result.status, result.body.code]).toEqual([path, 401, "UNAUTHENTICATED"]);
    }
  });

  it("let a learner read and pass a quiz through the router; a client-sent score or user id is refused", async () => {
    const rpc = clientAs(await newLearner({ db, id: "quizzer" }));
    const quiz = await rpc.quiz.get({ lessonId: course.quizId });
    expect(quiz.questions).toHaveLength(1);
    const answers = await quizAnswers({ db, lessonId: course.quizId });

    const withScore = { lessonId: course.quizId, answers, passed: true } as unknown as Parameters<typeof rpc.quiz.submit>[0];
    expect(await errorOf(rpc.quiz.submit(withScore))).toMatchObject({ code: "VALIDATION_FAILED", status: 400 });
    const withUser = { lessonId: course.quizId, answers, userId: "someone-else" } as unknown as Parameters<typeof rpc.quiz.submit>[0];
    expect(await errorOf(rpc.quiz.submit(withUser))).toMatchObject({ code: "VALIDATION_FAILED" });
    // A question answered twice, an answer with a "correct" flag, a typed answer too long.
    expect(await errorOf(rpc.quiz.submit({ lessonId: course.quizId, answers: [...answers, ...answers] }))).toMatchObject({ code: "VALIDATION_FAILED" });
    const flagged = answers.map((entry) => ({ ...entry, answer: { ...entry.answer, correct: true } })) as unknown as typeof answers;
    expect(await errorOf(rpc.quiz.submit({ lessonId: course.quizId, answers: flagged }))).toMatchObject({ code: "VALIDATION_FAILED" });
    const long = answers.map((entry) => ({ ...entry, answer: { type: "fill_blank" as const, text: "x".repeat(201) } }));
    expect(await errorOf(rpc.quiz.submit({ lessonId: course.quizId, answers: long }))).toMatchObject({ code: "VALIDATION_FAILED" });

    expect(await rpc.quiz.submit({ lessonId: course.quizId, answers })).toMatchObject({ passed: true, scorePercent: 100, completed: true, saved: true });
    expect((await rpc.learn.openLesson({ courseId: course.courseId, lessonId: course.quizId })).lesson.completed).toBe(true);
  });

  it("learn.lessonState: a learner's read starts the course and updates Continue; ticks and the PDF follow", async () => {
    const learner = await newLearner({ db, id: "state" });
    const rpc = clientAs(learner);
    const first = await rpc.learn.lessonState({ courseId: course.courseId, lessonId: course.documentId });
    expect(first).toMatchObject({ mode: "learner", completed: false, positionSeconds: 0, pdfAllowed: false, completedLessonIds: [], completedCount: 0, percentDone: 0 });
    const [started] = await rpc.learn.myLearning().then((view) => view.inProgress);
    expect(started).toMatchObject({ id: course.courseId, continueLessonId: course.documentId });

    await rpc.progress.completeDocument({ lessonId: course.documentId });
    await attachPdf(course.documentId);
    const after = await rpc.learn.lessonState({ courseId: course.courseId, lessonId: course.documentId });
    expect(after).toMatchObject({ completed: true, pdfAllowed: true, completedLessonIds: [course.documentId], completedCount: 1 });
    expect(after.lessonCount).toBeGreaterThan(1);
  });

  it("learn.lessonState: a video's credited position is the learner's own, and 0 in the owner's preview", async () => {
    const rpc = clientAs(await newLearner({ db, id: "watcher" }));
    const video = { courseId: course.courseId, lessonId: course.videoId };
    expect(await rpc.learn.lessonState(video)).toMatchObject({ mode: "learner", positionSeconds: 0 });
    // The first beat credits its margin only, whatever the browser claims.
    const { positionSeconds } = await rpc.progress.heartbeat({ lessonId: course.videoId, positionSeconds: 200 });
    expect(positionSeconds).toBe(5);
    expect(await rpc.learn.lessonState(video)).toMatchObject({ positionSeconds: 5, completed: false });
    expect(await clientAs(await newLearner({ db, id: "other-watcher" })).learn.lessonState(video)).toMatchObject({ positionSeconds: 0 });
    expect(await clientAs(AUTHOR).learn.lessonState(video)).toMatchObject({ mode: "preview", positionSeconds: 0 });
  });

  it("learn.lessonState: the author previews and nothing is saved; a stranger to an unpublished course gets 404", async () => {
    const preview = await clientAs(AUTHOR).learn.lessonState({ courseId: course.courseId, lessonId: course.documentId });
    expect(preview).toMatchObject({ mode: "preview", completed: false });
    expect((await clientAs(AUTHOR).learn.myLearning()).inProgress).toEqual([]);

    const starter = await newLearner({ db, id: "starter" });
    const stranger = await newLearner({ db, id: "stranger" });
    await clientAs(starter).learn.lessonState({ courseId: course.courseId, lessonId: course.documentId });
    expect(await errorOf(clientAs(starter).learn.lessonState({ courseId: course.courseId, lessonId: "01890000-0000-7000-8000-000000000000" }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
    await unpublish({ db, courseId: course.courseId });
    expect(await clientAs(starter).learn.lessonState({ courseId: course.courseId, lessonId: course.documentId })).toMatchObject({ mode: "learner" });
    expect(await errorOf(clientAs(stranger).learn.lessonState({ courseId: course.courseId, lessonId: course.documentId }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { ME_SUMMARY_MAX_COURSES } from "#shared/contracts/me";
import { POLICIES } from "#server/auth/policies";
import { openLesson } from "#server/features/progress/progress.service";
import { buildLearnerCourse, newLearner, VISITOR } from "#server/features/progress/tests/fixtures";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";
import { createMemoryFileStore } from "#server/testing/files";

// me.summary through the real router and policies: open to visitors with a signed-out answer, bounded input, and the
// user always the session's.

let db: Db;
const handler = createRpcHandler({ router, policies: POLICIES });

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("me.summary", () => {
  it("answers a visitor with signed out, not an error", async () => {
    const result = await callRpc({ handler, context: testContext({ db, actor: VISITOR }), path: "me/summary", input: { courseIds: [] } });
    expect(result).toEqual({ status: 200, body: { signedIn: false } });
  });

  it("refuses more course ids than the limit, and any other key such as a user id", async () => {
    const learner = await newLearner({ db, id: "learner-1" });
    const context = testContext({ db, actor: learner });
    const tooMany = Array.from({ length: ME_SUMMARY_MAX_COURSES + 1 }, (_, index) => `01890000-0000-7000-8000-${String(index).padStart(12, "0")}`);
    expect(await callRpc({ handler, context, path: "me/summary", input: { courseIds: tooMany } })).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_FAILED" },
    });
    const atLimit = tooMany.slice(0, ME_SUMMARY_MAX_COURSES);
    expect((await callRpc({ handler, context, path: "me/summary", input: { courseIds: atLimit } })).status).toBe(200);
    expect(await callRpc({ handler, context, path: "me/summary", input: { courseIds: [], userId: "learner-2" } })).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_FAILED" },
    });
  });

  it("reads the session user's progress only", async () => {
    const course = await buildLearnerCourse({ db, key: "intro" });
    const learner = await newLearner({ db, id: "learner-1" });
    const other = await newLearner({ db, id: "learner-2" });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: Date.now() });

    const mine = await callRpc({ handler, context: testContext({ db, actor: learner }), path: "me/summary", input: { courseIds: [course.courseId] } });
    expect(mine.body).toMatchObject({ signedIn: true, courses: [{ courseId: course.courseId, percentDone: 0 }] });
    const theirs = await callRpc({ handler, context: testContext({ db, actor: other }), path: "me/summary", input: { courseIds: [course.courseId] } });
    expect(theirs.body).toMatchObject({ signedIn: true, courses: [], continueLearning: null });
  });
});

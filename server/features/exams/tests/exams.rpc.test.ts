import { beforeEach, describe, expect, it } from "vitest";
import { POLICIES } from "#server/auth/policies";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";
import { finishLessons, newExamLearner, T0 } from "./fixtures";

// The exam and certificate-name procedures through the real router and policies.

let db: Db;
const handler = createRpcHandler({ router, policies: POLICIES });

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("exam procedures", () => {
  it("refuse a visitor with 401 on every exam call, before reading input", async () => {
    for (const path of ["exam/get", "exam/start", "exam/saveAnswer", "exam/submit"]) {
      const result = await callRpc({ handler, context: testContext({ db }), path, input: { nonsense: true } });
      expect([path, result.status, result.body.code]).toEqual([path, 401, "UNAUTHENTICATED"]);
    }
  });

  it("an unverified learner may open and start the exam (the certificate waits for verification)", async () => {
    const { course, learner, userId } = await newExamLearner({
      db,
      key: "rpc-exam",
      userId: "rpc-learner",
      emailVerified: false,
    });
    await finishLessons({ db, actor: learner, course, now: T0 });
    const context = testContext({ db, actor: learner });
    const profile = await callRpc({ handler, context, path: "profile/get" });
    const saved = await callRpc({ handler, context, path: "profile/update", input: { expectedVersion: profile.body.version, certificateName: " Dara  Sok " } });
    expect(saved.status).toBe(200);
    expect(saved.body.certificateName).toBe("Dara Sok");
    const started = await callRpc({ handler, context, path: "exam/start", input: { courseId: course.courseId } });
    expect([started.status, started.body.status]).toEqual([200, "open"]);
    expect(userId).toBe("rpc-learner");
  });

  it("refuses a certificate name in Khmer script with 400, and saves nothing", async () => {
    const { learner } = await newExamLearner({ db, key: "rpc-name", userId: "rpc-name" });
    const context = testContext({ db, actor: learner });
    const profile = await callRpc({ handler, context, path: "profile/get" });
    const refused = await callRpc({ handler, context, path: "profile/update", input: { expectedVersion: profile.body.version, certificateName: "សុខ ដារា" } });
    expect([refused.status, refused.body.code]).toEqual([400, "VALIDATION_FAILED"]);
    const after = await callRpc({ handler, context, path: "profile/get" });
    expect(after.body.certificateName).toBeNull();
  });
});

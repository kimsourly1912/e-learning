// The nickname queue is the admin's (M27, decision 0067): an author could otherwise reset any learner's nickname.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { auditEvents } from "#server/db/schema/audit";
import { profiles } from "#server/db/schema/profiles";
import { nicknameReports } from "#server/db/schema/reports";
import { getMyProfile } from "#server/features/profiles";
import { createReport } from "#server/features/reports/reports.service";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createAuthorTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestUser, TEST_AUTHOR_ID } from "#server/testing/users";

const handler = createRpcHandler({ router, policies: POLICIES });

describe("report.listOpen and report.resolve", () => {
  it("answer 403 to an author who isn't an admin, and change nothing", async () => {
    const { db } = await createAuthorTestDb();
    await insertTestUser({ db, id: "reported", emailVerified: true });
    await insertTestUser({ db, id: "reporter", emailVerified: true });
    const { nickname } = await getMyProfile({ db, userId: "reported", now: 1000 });
    await createReport({ db, actor: { kind: "user", userId: "reporter", emailVerified: true, isAdmin: false, isAuthor: false }, input: { nickname }, now: 1000 });
    const before = await db.select().from(nicknameReports).all();
    const author: Actor = { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true };
    const call = (path: string, actor: Actor, input?: unknown) => callRpc({ handler, context: testContext({ db, actor }), path, input });

    expect((await call("report/listOpen", author)).status).toBe(403);
    expect((await call("report/resolve", author, { reportId: before[0]!.id, action: "reset" })).status).toBe(403);
    expect(await db.select().from(nicknameReports).all()).toEqual(before);
    expect((await db.select().from(profiles).where(eq(profiles.userId, "reported")).get())?.nickname).toBe(nickname);
    expect(await db.select().from(auditEvents).all()).toEqual([]);

    expect((await call("report/listOpen", { ...author, isAdmin: true, isAuthor: false })).status).toBe(200);
  });
});

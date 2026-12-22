// account.delete and stats.overview through the real router and policies.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { user } from "#server/db/schema/auth";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

let db: Db;
const handler = createRpcHandler({ router, policies: POLICIES });

beforeEach(async () => {
  ({ db } = await createTestDb());
});

interface CallOptions {
  path: string;
  actor: Actor;
}

function call(options: CallOptions) {
  const { path, actor } = options;
  return callRpc({ handler, context: testContext({ db, actor }), path });
}

describe("account.delete", () => {
  it("refuses a visitor", async () => {
    expect(await call({ path: "account/delete", actor: { kind: "visitor" } })).toMatchObject({ status: 401, body: { code: "UNAUTHENTICATED" } });
  });

  it("deletes the caller's own account, never one named in the input", async () => {
    await insertTestUser({ db, id: "rpc-leaver" });
    await insertTestUser({ db, id: "rpc-other" });
    const actor: Actor = { kind: "user", userId: "rpc-leaver", emailVerified: false, isAdmin: false, isAuthor: false, signedInAt: Date.now() - 1000 };
    const result = await callRpc({ handler, context: testContext({ db, actor }), path: "account/delete", input: { userId: "rpc-other" } });
    expect(result).toMatchObject({ status: 200, body: { deleted: true } });
    expect(await db.select().from(user).where(eq(user.id, "rpc-leaver")).get()).toBeUndefined();
    expect(await db.select().from(user).where(eq(user.id, "rpc-other")).get()).toBeDefined();
  });

  it("asks a session older than 24 hours to sign in again", async () => {
    await insertTestUser({ db, id: "rpc-stale" });
    const actor: Actor = { kind: "user", userId: "rpc-stale", emailVerified: true, isAdmin: false, isAuthor: false, signedInAt: Date.now() - 25 * 60 * 60 * 1000 };
    expect(await call({ path: "account/delete", actor })).toMatchObject({ status: 403, body: { code: "REAUTH_REQUIRED" } });
  });
});

describe("stats.overview", () => {
  it("is the author's only", async () => {
    expect(await call({ path: "stats/overview", actor: { kind: "visitor" } })).toMatchObject({ status: 401 });
    expect(await call({
      path: "stats/overview",
      actor: { kind: "user", userId: "rpc-learner", emailVerified: true, isAdmin: false, isAuthor: false },
    })).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
    const author: Actor = { kind: "user", userId: "rpc-author", emailVerified: true, isAdmin: false, isAuthor: true };
    expect(await call({ path: "stats/overview", actor: author })).toMatchObject({ status: 200, body: { courses: [] } });
  });
});

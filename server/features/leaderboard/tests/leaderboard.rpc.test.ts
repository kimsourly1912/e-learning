import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { inferRPCMethodFromContractRouter } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { contract } from "#shared/contracts";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { profiles } from "#server/db/schema/profiles";
import { getMyProfile } from "#server/features/profiles";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

// The leaderboard and report procedures through the real router and policies, with the app's own client setup (GET for
// the public boards, as a server-rendered page sends them).

let db: Db;
const handler = createRpcHandler({ router, policies: POLICIES });
const methods: string[] = [];
const VISITOR: Actor = { kind: "visitor" };
const AUTHOR: Actor = { kind: "user", userId: "rpc-author", emailVerified: true, isAdmin: false, isAuthor: true };

beforeEach(async () => {
  ({ db } = await createTestDb());
  methods.length = 0;
});

function clientFor(actor: Actor) {
  const link = new RPCLink({
    url: "http://localhost/rpc",
    method: inferRPCMethodFromContractRouter(contract),
    fetch: async (request) => {
      methods.push((request as Request).method);
      const { response } = await handler.handle(request as Request, { prefix: "/rpc", context: testContext({ db, actor }) });
      return response ?? new Response(null, { status: 404 });
    },
  });
  return createORPCClient<ContractRouterClient<typeof contract>>(link);
}

interface LearnerOptions {
  id: string;
  nickname: string;
  emailVerified?: boolean;
}

async function learner(options: LearnerOptions): Promise<Actor> {
  const { id, nickname, emailVerified = true } = options;
  await insertTestUser({ db, id, emailVerified });
  await getMyProfile({ db, userId: id, now: Date.now() });
  await db.update(profiles).set({ nickname }).where(eq(profiles.userId, id));
  return { kind: "user", userId: id, emailVerified, isAdmin: false, isAuthor: false };
}

describe("leaderboard procedures", () => {
  it("both boards are open to a visitor, go as GET, and give no place", async () => {
    const visitor = clientFor(VISITOR);
    expect(await visitor.leaderboard.weekly()).toMatchObject({ entries: [], me: null, lastWeek: { entries: [] } });
    expect(await visitor.leaderboard.allTime()).toEqual({ entries: [], me: null });
    expect(methods).toEqual(["GET", "GET"]);
  });
});

describe("report procedures", () => {
  it("report.create needs a verified email; a visitor is 401; the input is only a nickname", async () => {
    await learner({ id: "rpc-bad", nickname: "RudeName" });
    const asVisitor = await callRpc({ handler, context: testContext({ db }), path: "report/create", input: { nickname: "RudeName" } });
    expect([asVisitor.status, asVisitor.body.code]).toEqual([401, "UNAUTHENTICATED"]);
    const unverified = await learner({ id: "rpc-new", nickname: "NewName", emailVerified: false });
    const early = await callRpc({ handler, context: testContext({ db, actor: unverified }), path: "report/create", input: { nickname: "RudeName" } });
    expect([early.status, early.body.code]).toEqual([403, "EMAIL_NOT_VERIFIED"]);

    const reporter = await learner({ id: "rpc-reporter", nickname: "Reporter" });
    const sneaky = await callRpc({ handler, context: testContext({ db, actor: reporter }), path: "report/create", input: { nickname: "RudeName", reporterUserId: "rpc-bad" } });
    expect([sneaky.status, sneaky.body.code]).toEqual([400, "VALIDATION_FAILED"]);
    expect(await clientFor(reporter).report.create({ nickname: "  rudename " })).toEqual({ reported: true });
  });

  it("only the admin lists and resolves reports: a learner and an author get 403", async () => {
    await learner({ id: "rpc-bad-2", nickname: "RudeTwo" });
    const reporter = await learner({ id: "rpc-reporter-2", nickname: "ReporterTwo" });
    await clientFor(reporter).report.create({ nickname: "RudeTwo" });
    for (const actor of [reporter, AUTHOR]) {
      for (const path of ["report/listOpen", "report/resolve"]) {
        const result = await callRpc({ handler, context: testContext({ db, actor }), path, input: { reportId: crypto.randomUUID(), action: "dismiss" } });
        expect([path, result.status, result.body.code]).toEqual([path, 403, "FORBIDDEN"]);
      }
    }
    const admin = clientFor({ ...AUTHOR, isAdmin: true });
    const { reports } = await admin.report.listOpen();
    expect(reports).toMatchObject([{ nickname: "RudeTwo", reportCount: 1, stillInUse: true }]);
    expect(JSON.stringify(reports)).not.toContain("rpc-");
    expect(await admin.report.resolve({ reportId: reports[0]!.reportId, action: "dismiss" })).toEqual({ status: "dismissed", resolvedCount: 1, newNickname: null });
  });
});

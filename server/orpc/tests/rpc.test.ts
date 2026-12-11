import { implement, traverseContractProcedures } from "@orpc/server";
import * as v from "valibot";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contractBase } from "#shared/contracts/base";
import { contract } from "#shared/contracts";
import { anyone, POLICIES, signedIn } from "#server/auth/policies";
import { outboxMessageStatement } from "#server/features/outbox";
import { getOutboxMessage } from "#server/features/outbox/outbox.repository";
import type { RpcContext } from "#server/orpc/context";
import { createRpcHandler } from "#server/orpc/handler";
import { deliverOutboxAfterCommit } from "#server/orpc/outbox";
import { router } from "#server/orpc/router";
import { createTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { sharedError } from "#server/utils/errors";

// A test router built exactly like the real one (same handler factory), with procedures that hit
// each rule: no policy, a typo, a policy that refuses visitors, and errors of every kind.
const testContract = {
  open: contractBase.meta({ policy: "test.open" }).output(v.object({ ok: v.boolean() })),
  noPolicy: contractBase.output(v.object({ ok: v.boolean() })),
  typo: contractBase.meta({ policy: "test.opne" }).output(v.object({ ok: v.boolean() })),
  members: contractBase
    .meta({ policy: "test.members" })
    .input(v.object({ count: v.number() }))
    .output(v.object({ count: v.number() })),
  conflict: contractBase.meta({ policy: "test.open" }),
  internalAppError: contractBase.meta({ policy: "test.open" }),
  crash: contractBase.meta({ policy: "test.open" }),
  sendMail: contractBase.meta({ policy: "test.open" }).output(v.object({ id: v.string() })),
};

const testPolicies = { "test.open": anyone, "test.members": signedIn };
const tos = implement(testContract).$context<RpcContext>();
const handlerSpy = vi.fn();

const testRouter = tos.router({
  open: tos.open.handler(() => { handlerSpy("open"); return { ok: true }; }),
  noPolicy: tos.noPolicy.handler(() => { handlerSpy("noPolicy"); return { ok: true }; }),
  typo: tos.typo.handler(() => { handlerSpy("typo"); return { ok: true }; }),
  members: tos.members.handler(({ input }) => { handlerSpy("members"); return { count: input.count }; }),
  conflict: tos.conflict.handler(() => { throw sharedError("VERSION_CONFLICT", { data: { currentVersion: 3 } }); }),
  internalAppError: tos.internalAppError.handler(() => { throw sharedError("INTERNAL", { message: "secret detail" }); }),
  crash: tos.crash.handler(() => { throw new Error("database password is hunter2"); }),
  sendMail: tos.sendMail.handler(async ({ context }) => {
    const { id, statement } = outboxMessageStatement({
      db: context.db,
      message: { kind: "email", payload: { to: "learner@example.com", subject: "Hi", text: "link" } },
      now: Date.now(),
    });
    await runBatch({ db: context.db, steps: [{ statement }] });
    deliverOutboxAfterCommit({ context, ids: [id] });
    return { id };
  }),
});

const handler = createRpcHandler({ router: testRouter, policies: testPolicies });
const learner = { kind: "user", userId: "u1", emailVerified: true, isAuthor: false } as const;
let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
  handlerSpy.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("default deny", () => {
  it("a procedure with a policy that allows runs", async () => {
    const result = await callRpc({ handler, context: testContext({ db }), path: "open" });
    expect(result).toEqual({ status: 200, body: { ok: true } });
  });

  it("a procedure with no policy is refused and never runs", async () => {
    const result = await callRpc({ handler, context: testContext({ db, actor: learner }), path: "noPolicy" });
    expect(result.status).toBe(403);
    expect(result.body.code).toBe("FORBIDDEN");
    expect(handlerSpy).not.toHaveBeenCalled();
  });

  it("an unknown policy is an internal error with only the request id", async () => {
    const result = await callRpc({ handler, context: testContext({ db, actor: learner }), path: "typo" });
    expect(result.status).toBe(500);
    expect(result.body).toMatchObject({ code: "INTERNAL", data: { requestId: "test-request-id" } });
    expect(JSON.stringify(result.body)).not.toContain("opne");
    expect(handlerSpy).not.toHaveBeenCalled();
  });

  it("checks the policy before input validation", async () => {
    // A visitor sending bad input learns only that they must sign in.
    const result = await callRpc({ handler, context: testContext({ db }), path: "members", input: { count: "x" } });
    expect(result.status).toBe(401);
    expect(result.body.code).toBe("UNAUTHENTICATED");
  });

  it("validates input once the policy allows", async () => {
    const bad = await callRpc({ handler, context: testContext({ db, actor: learner }), path: "members", input: { count: "x" } });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("VALIDATION_FAILED");
    expect(bad.body.data).toEqual({ issues: [expect.objectContaining({ path: ["count"] })] });

    const good = await callRpc({ handler, context: testContext({ db, actor: learner }), path: "members", input: { count: 2 } });
    expect(good).toEqual({ status: 200, body: { count: 2 } });
  });
});

describe("errors", () => {
  it("an app error keeps its code, status and safe data", async () => {
    const result = await callRpc({ handler, context: testContext({ db }), path: "conflict" });
    expect(result.status).toBe(409);
    expect(result.body).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: 3 } });
  });

  it("a 5xx app error carries only the request id", async () => {
    const result = await callRpc({ handler, context: testContext({ db }), path: "internalAppError" });
    expect(result.status).toBe(500);
    expect(result.body).toMatchObject({ code: "INTERNAL", data: { requestId: "test-request-id" } });
    expect(JSON.stringify(result.body)).not.toContain("secret detail");
  });

  it("an unexpected error carries only the request id and is logged", async () => {
    const result = await callRpc({ handler, context: testContext({ db }), path: "crash" });
    expect(result.status).toBe(500);
    expect(result.body).toMatchObject({ code: "INTERNAL", data: { requestId: "test-request-id" } });
    expect(JSON.stringify(result.body)).not.toContain("hunter2");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("test-request-id"));
  });

  it("an unknown procedure is not matched", async () => {
    const result = await callRpc({ handler, context: testContext({ db }), path: "nope" });
    expect(result.status).toBe(404);
  });
});

describe("outbox after commit", () => {
  it("delivers the committed message through waitUntil", async () => {
    const pending: Promise<unknown>[] = [];
    const email = vi.fn(async () => {});
    const context = testContext({ db, outboxSenders: { email, r2Delete: async () => {} }, waitUntil: (promise) => pending.push(promise) });

    const result = await callRpc({ handler, context, path: "sendMail" });
    expect(result.status).toBe(200);
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(email).toHaveBeenCalledTimes(1);
    expect((await getOutboxMessage({ db, id: String(result.body.id) }))?.status).toBe("sent");
  });
});

describe("the real router", () => {
  function listProcedures() {
    const procedures: { path: string; policy: unknown }[] = [];
    traverseContractProcedures({ router: contract, path: [] }, ({ contract: procedure, path }) => {
      procedures.push({ path: path.join("."), policy: procedure["~orpc"].meta.policy });
    });
    return procedures;
  }

  it("has procedures to check", () => {
    expect(listProcedures().length).toBeGreaterThan(0);
  });

  it.each(listProcedures())("$path names a known policy", ({ policy }) => {
    expect(typeof policy).toBe("string");
    expect(Object.hasOwn(POLICIES, policy as string)).toBe(true);
  });

  it("serves health.check to a visitor", async () => {
    const realHandler = createRpcHandler({ router, policies: POLICIES });
    const result = await callRpc({ handler: realHandler, context: testContext({ db }), path: "health/check" });
    expect(result).toEqual({ status: 200, body: { ok: true } });
  });
});

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "#server/auth/actor";
import { apiKeyActor } from "#server/auth/api-key-actor";
import type { Auth } from "#server/auth/auth";
import { POLICIES } from "#server/auth/policies";
import { auditEvents } from "#server/db/schema/audit";
import { apikey, user } from "#server/db/schema/auth";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { createTestAuth } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import { callRpc, testContext } from "#server/testing/rpc";
import type { Db } from "#server/utils/db";

// apiKey.create, list and revoke (M22, decision 0058) through the real router: the author's own keys only, shown once,
// stored hashed, audited by id.

const START = Date.parse("2026-12-19T00:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const handler = createRpcHandler({ router, policies: POLICIES });

let db: Db;
let auth: Auth;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  ({ db } = await createTestDb());
  auth = createTestAuth({ db });
  for (const [id, isAuthor] of [["author-1", true], ["learner-1", false], ["author-2", true]] as const) {
    await db.insert(user).values({ id, name: id, email: `${id}@example.com`, authorStatus: isAuthor ? "active" : "none", createdAt: new Date(START), updatedAt: new Date(START) });
  }
});

afterEach(() => {
  vi.useRealTimers();
});

interface AuthorOptions {
  userId?: string;
  signedInAt?: number;
}

function author(options: AuthorOptions = {}): Actor {
  const { userId = "author-1", signedInAt = START - HOUR } = options;
  return { kind: "user", userId, emailVerified: true, isAdmin: false, isAuthor: true, signedInAt };
}

interface CallOptions {
  path: string;
  actor: Actor;
  input?: unknown;
}

function call(options: CallOptions) {
  const { path, actor, input } = options;
  return callRpc({ handler, context: testContext({ db, auth, actor }), path, input });
}

const newKey = { name: "Claude on my laptop", expiresInDays: 30 };

describe("apiKey.create", () => {
  it("answers the whole key once, with course:import always on and the chosen expiry", async () => {
    const { status, body } = await call({ path: "apiKey/create", actor: author(), input: { ...newKey, expiresInDays: 7 } });
    expect(status).toBe(200);
    expect(body).toMatchObject({ name: "Claude on my laptop", scopes: ["course:import"], createdAt: START, expiresAt: START + 7 * DAY, lastUsedAt: null });
    expect(body.key).toMatch(/^el_[A-Za-z]{64}$/);
    expect(body.start).toBe((body.key as string).slice(0, 8));

    const replace = await call({
      path: "apiKey/create",
      actor: author(),
      input: { ...newKey, scopes: ["course:replace"] },
    });
    expect(replace.body.scopes).toEqual(["course:import", "course:replace"]);
  });

  it("refuses a learner, a visitor and a key's own owner who is a learner", async () => {
    expect((await call({
      path: "apiKey/create",
      actor: { kind: "user", userId: "learner-1", emailVerified: true, isAdmin: false, isAuthor: false, signedInAt: START },
      input: newKey,
    })).body.code).toBe("FORBIDDEN");
    expect((await call({ path: "apiKey/create", actor: { kind: "visitor" }, input: newKey })).body.code).toBe("UNAUTHENTICATED");
    expect((await call({ path: "apiKey/list", actor: { kind: "visitor" } })).body.code).toBe("UNAUTHENTICATED");
    expect((await call({
      path: "apiKey/revoke",
      actor: { kind: "user", userId: "learner-1", emailVerified: true, isAdmin: false, isAuthor: false },
      input: { id: "x" },
    })).body.code).toBe("FORBIDDEN");
    expect(await db.select().from(apikey).all()).toEqual([]);
  });

  it("needs a sign-in in the last 24 hours", async () => {
    const noSignInTime: Actor = { kind: "user", userId: "author-1", emailVerified: true, isAdmin: false, isAuthor: true };
    for (const actor of [author({ userId: "author-1", signedInAt: START - DAY }), author({ userId: "author-1", signedInAt: START - DAY - 1 }), noSignInTime]) {
      const { status, body } = await call({ path: "apiKey/create", actor, input: newKey });
      expect([status, body.code], JSON.stringify(actor)).toEqual([403, "REAUTH_REQUIRED"]);
    }
    expect((await call({
      path: "apiKey/create",
      actor: author({ userId: "author-1", signedInAt: START - DAY + 1 }),
      input: newKey,
    })).status).toBe(200);
  });

  it("takes only 7, 30 or 90 days, a name of 1 to 32 characters and the two scopes", async () => {
    for (const input of [
      { ...newKey, expiresInDays: 1 },
      { ...newKey, expiresInDays: 60 },
      { ...newKey, expiresInDays: 365 },
      { name: "agent" },
      { ...newKey, name: "   " },
      { ...newKey, name: "x".repeat(33) },
      { ...newKey, scopes: ["course:publish"] },
      { ...newKey, scopes: ["course:*"] },
      { ...newKey, userId: "author-2" },
    ]) {
      expect((await call({ path: "apiKey/create", actor: author(), input })).body.code, JSON.stringify(input)).toBe("VALIDATION_FAILED");
    }
    expect(await db.select().from(apikey).all()).toEqual([]);
  });

  it("refuses a 6th unexpired key; an expired one doesn't count", async () => {
    for (let n = 0; n < 5; n += 1) expect((await call({
      path: "apiKey/create",
      actor: author(),
      input: { ...newKey, expiresInDays: n === 0 ? 7 : 30 },
    })).status).toBe(200);
    const sixth = await call({ path: "apiKey/create", actor: author(), input: newKey });
    expect([sixth.status, sixth.body.code]).toEqual([409, "API_KEY_LIMIT"]);

    vi.setSystemTime(START + 7 * DAY + 1);
    expect((await call({
      path: "apiKey/create",
      actor: author({ userId: "author-1", signedInAt: Date.now() - HOUR }),
      input: newKey,
    })).status).toBe(200);
  });

  it("writes an audit row with the key id, scopes and expiry, never the key, hash or name", async () => {
    const { body } = await call({
      path: "apiKey/create",
      actor: author(),
      input: { ...newKey, scopes: ["course:replace"] },
    });
    const [row] = await db.select().from(apikey).all();
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.action, "apiKey.create")).all();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: "author-1", targetType: "api_key", targetId: body.id });
    expect(JSON.parse(audit[0]!.metadataJson)).toEqual({ scopes: "course:import,course:replace", expiresAt: START + 30 * DAY });
    const text = JSON.stringify(audit);
    for (const secret of [body.key as string, row!.key, "Claude on my laptop"]) expect(text).not.toContain(secret);
  });
});

describe("apiKey.list", () => {
  it("lists the author's own keys without the key or its hash, with last use", async () => {
    const created = await call({ path: "apiKey/create", actor: author(), input: newKey });
    await call({ path: "apiKey/create", actor: author({ userId: "author-2" }), input: newKey });
    expect((await apiKeyActor({ auth, db, authorization: `Bearer ${created.body.key as string}` })).ok).toBe(true);

    const { body } = await call({ path: "apiKey/list", actor: author() });
    expect(body).toEqual([{
      id: created.body.id,
      name: "Claude on my laptop",
      start: created.body.start,
      scopes: ["course:import"],
      createdAt: START,
      expiresAt: START + 30 * DAY,
      lastUsedAt: START,
    }]);
    const [row] = await db.select().from(apikey).where(eq(apikey.id, created.body.id as string)).all();
    expect(JSON.stringify(body)).not.toContain(row!.key);
    expect(JSON.stringify(body)).not.toContain(created.body.key as string);
  });
});

describe("apiKey.revoke", () => {
  it("deletes the author's own key at once; its next call is invalid", async () => {
    const created = await call({ path: "apiKey/create", actor: author(), input: newKey });
    expect((await call({ path: "apiKey/revoke", actor: author(), input: { id: created.body.id } })).body).toEqual({ ok: true });
    expect(await apiKeyActor({ auth, db, authorization: `Bearer ${created.body.key as string}` })).toEqual({ ok: false, reason: "invalid" });

    const audit = await db.select().from(auditEvents).where(eq(auditEvents.action, "apiKey.revoke")).all();
    expect(audit[0]).toMatchObject({ actorId: "author-1", targetType: "api_key", targetId: created.body.id });
    expect(JSON.parse(audit[0]!.metadataJson)).toEqual({ scopes: "course:import", expiresAt: START + 30 * DAY });

    const again = await call({ path: "apiKey/revoke", actor: author(), input: { id: created.body.id } });
    expect([again.status, again.body.code]).toEqual([404, "API_KEY_NOT_FOUND"]);
  });

  it("another author's key id is not found, and the key keeps working", async () => {
    const theirs = await call({ path: "apiKey/create", actor: author({ userId: "author-2" }), input: newKey });
    const { status, body } = await call({ path: "apiKey/revoke", actor: author(), input: { id: theirs.body.id } });
    expect([status, body.code]).toEqual([404, "API_KEY_NOT_FOUND"]);
    expect((await apiKeyActor({ auth, db, authorization: `Bearer ${theirs.body.key as string}` })).ok).toBe(true);
  });
});

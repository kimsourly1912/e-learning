import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actorFromHeaders } from "#server/auth/actor";
import { apiKeyActor, bearerApiKey } from "#server/auth/api-key-actor";
import { API_KEY_CONFIG_ID, API_KEY_DISABLED_PATHS } from "#server/auth/api-key-config";
import type { Auth } from "#server/auth/auth";
import { apikey, user } from "#server/db/schema/auth";
import { createTestAuth, TEST_AUTH_BASE_URL } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { API_KEY_CALLS_PER_HOUR } from "#shared/api-keys";

// The API key plugin as configured (M22, decision 0058), on SQLite from the real migrations: a key is never a session,
// the plugin's HTTP endpoints are closed, only the hash is stored, and the key actor refuses every bad key alike.

const START = Date.parse("2026-12-19T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = "correct horse battery";

let db: Db;
let auth: Auth;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  ({ db } = await createTestDb());
  auth = createTestAuth({ db });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Signs up, makes the account the author, and returns its cookie header. */
async function signUpAuthor(email = "author@example.com") {
  const { headers, response } = await auth.api.signUpEmail({ body: { email, password: PASSWORD, name: "Author" }, returnHeaders: true });
  await db.update(user).set({ authorStatus: "active" }).where(eq(user.id, response.user.id));
  const cookie = headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  return { userId: response.user.id, cookie };
}

async function makeKey(options: { userId: string; actions?: string[]; days?: number }) {
  const { userId, actions = ["import"], days = 30 } = options;
  return auth.api.createApiKey({
    body: { configId: API_KEY_CONFIG_ID, userId, name: "agent", expiresIn: days * 86400, permissions: { course: actions } },
  });
}

function bearer(key: string) {
  return `Bearer ${key}`;
}

describe("a key is never a session", () => {
  it("/rpc builds a visitor from a request that carries only a key, in Authorization or x-api-key", async () => {
    const { userId } = await signUpAuthor();
    const { key } = await makeKey({ userId });
    const headerSets: Record<string, string>[] = [{ authorization: bearer(key) }, { "x-api-key": key }];
    for (const headers of headerSets) {
      expect(await actorFromHeaders({ auth, headers: new Headers(headers), now: Date.now() })).toEqual({ kind: "visitor" });
    }
  });

  it("get-session answers no session for a key in x-api-key or Authorization", async () => {
    const { userId } = await signUpAuthor();
    const { key } = await makeKey({ userId });
    const headerSets: Record<string, string>[] = [{ "x-api-key": key }, { authorization: bearer(key) }];
    for (const headers of headerSets) {
      const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/get-session`, { headers }));
      expect(response.status).toBe(200);
      expect(await response.json()).toBeNull();
    }
  });

  it("the plugin's five HTTP endpoints answer 404, even with the author's cookie", async () => {
    const { cookie } = await signUpAuthor();
    expect(API_KEY_DISABLED_PATHS).toEqual(["/api-key/create", "/api-key/get", "/api-key/list", "/api-key/update", "/api-key/delete"]);
    const calls = [
      { method: "POST", path: "/api-key/create", body: { name: "mine" } },
      { method: "GET", path: "/api-key/get?id=x" },
      { method: "GET", path: "/api-key/list" },
      { method: "POST", path: "/api-key/update", body: { keyId: "x", name: "y" } },
      { method: "POST", path: "/api-key/delete", body: { keyId: "x" } },
    ];
    for (const { method, path, body } of calls) {
      const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth${path}`, {
        method,
        headers: { cookie, origin: TEST_AUTH_BASE_URL, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }));
      expect(response.status, path).toBe(404);
    }
    expect(await db.select().from(apikey).all()).toEqual([]);
  });

  it("verify is not reachable over HTTP either (server-only in the plugin)", async () => {
    const { userId } = await signUpAuthor();
    const { key } = await makeKey({ userId });
    const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/api-key/verify`, {
      method: "POST",
      headers: { origin: TEST_AUTH_BASE_URL, "content-type": "application/json" },
      body: JSON.stringify({ key }),
    }));
    expect(response.status).toBe(404);
  });
});

describe("storage", () => {
  it("the row holds the SHA-256 hash (base64url) and the first characters, never the key", async () => {
    const { userId } = await signUpAuthor();
    const created = await makeKey({ userId });
    expect(created.key).toMatch(/^el_[A-Za-z]{64}$/);
    const [row] = await db.select().from(apikey).all();
    expect(row!.key).toBe(createHash("sha256").update(created.key).digest("base64url"));
    expect(row!.start).toBe(created.key.slice(0, 8));
    expect(JSON.stringify(row)).not.toContain(created.key.slice(3));
    expect(row!.expiresAt?.getTime()).toBe(START + 30 * DAY);
    expect(row!.rateLimitMax).toBe(API_KEY_CALLS_PER_HOUR);
    expect(row!.rateLimitTimeWindow).toBe(60 * 60 * 1000);
  });

  it("the plugin refuses an expiry under 7 or over 90 days", async () => {
    const { userId } = await signUpAuthor();
    await expect(makeKey({ userId, days: 6 })).rejects.toThrow();
    await expect(makeKey({ userId, days: 91 })).rejects.toThrow();
  });
});

describe("the key actor", () => {
  it("reads only a Bearer key of our shape", () => {
    const key = `el_${"a".repeat(64)}`;
    expect(bearerApiKey(bearer(key))).toBe(key);
    expect(bearerApiKey(`bearer ${key}`)).toBe(key);
    expect(bearerApiKey(key)).toBeNull();
    expect(bearerApiKey(`Basic ${key}`)).toBeNull();
    expect(bearerApiKey(bearer(key.slice(0, -1)))).toBeNull();
    expect(bearerApiKey(bearer(`xx_${"a".repeat(64)}`))).toBeNull();
    expect(bearerApiKey(undefined)).toBeNull();
  });

  it("a good key gives its owner, key id and scopes, with the author flag read from the user row", async () => {
    const { userId } = await signUpAuthor();
    const created = await makeKey({ userId, actions: ["import", "replace"] });
    const result = await apiKeyActor({ auth, db, authorization: bearer(created.key) });
    expect(result).toEqual({ ok: true, actor: { kind: "apiKey", userId, keyId: created.id, scopes: ["course:import", "course:replace"], isAuthor: true } });

    await db.update(user).set({ authorStatus: "revoked" }).where(eq(user.id, userId));
    const after = await apiKeyActor({ auth, db, authorization: bearer(created.key) });
    expect(after.ok && after.actor.isAuthor).toBe(false);
  });

  it("a key of a suspended author is no author's key, although they are still an active author (M28)", async () => {
    const { userId } = await signUpAuthor();
    const { key } = await makeKey({ userId });
    await db.update(user).set({ suspendedAt: new Date(START), suspendedReason: "Spam", suspendedBy: "admin" }).where(eq(user.id, userId));
    const result = await apiKeyActor({ auth, db, authorization: bearer(key) });
    expect(result).toMatchObject({ ok: true, actor: { userId, isAuthor: false } });
  });

  it("missing, wrong, cut, expired and revoked keys are all just invalid", async () => {
    const { userId } = await signUpAuthor();
    const good = await makeKey({ userId, days: 7 });
    const revoked = await makeKey({ userId });
    await db.delete(apikey).where(eq(apikey.id, revoked.id));
    const wrong = `el_${"Q".repeat(64)}`;
    for (const authorization of [undefined, "", bearer(wrong), bearer(good.key.slice(0, -1)), `Bearer ${good.key}x`, bearer(revoked.key)]) {
      expect(await apiKeyActor({ auth, db, authorization }), String(authorization)).toEqual({ ok: false, reason: "invalid" });
    }

    vi.setSystemTime(START + 7 * DAY + 1);
    expect(await apiKeyActor({ auth, db, authorization: bearer(good.key) })).toEqual({ ok: false, reason: "invalid" });
    // The plugin deletes an expired key on its next use.
    expect(await db.select().from(apikey).where(eq(apikey.id, good.id)).all()).toEqual([]);
  });

  it("a key of another configuration or without our permissions is invalid", async () => {
    const { userId } = await signUpAuthor();
    const created = await makeKey({ userId });
    await db.update(apikey).set({ permissions: JSON.stringify({ course: ["publish"] }) }).where(eq(apikey.id, created.id));
    expect(await apiKeyActor({ auth, db, authorization: bearer(created.key) })).toEqual({ ok: false, reason: "invalid" });
  });

  it(`allows ${API_KEY_CALLS_PER_HOUR} calls, then refuses with a retry time until an hour has passed`, async () => {
    const { userId } = await signUpAuthor();
    const { key } = await makeKey({ userId });
    for (let call = 0; call < API_KEY_CALLS_PER_HOUR; call += 1) {
      expect((await apiKeyActor({ auth, db, authorization: bearer(key) })).ok).toBe(true);
    }
    const refused = await apiKeyActor({ auth, db, authorization: bearer(key) });
    expect(refused).toEqual({ ok: false, reason: "rate_limited", retryAfterSeconds: 3600 });

    vi.setSystemTime(START + 60 * 60 * 1000 + 1);
    expect((await apiKeyActor({ auth, db, authorization: bearer(key) })).ok).toBe(true);
  });
});

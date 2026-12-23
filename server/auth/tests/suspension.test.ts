import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { actorFromHeaders } from "#server/auth/actor";
import type { Auth } from "#server/auth/auth";
import { readSession, sessionHasEnded } from "#server/auth/session";
import { session, user } from "#server/db/schema/auth";
import type { EmailPayload } from "#server/features/outbox";
import { createTestAuth, TEST_AUTH_BASE_URL } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { ACCOUNT_SUSPENDED } from "#shared/auth";

// Suspended accounts and the admin's Google-only sign-in (M28, decision 0068), on the real Better Auth config.

const PASSWORD = "correct horse battery";
const EMAIL = "person@example.com";

let db: Db;
let auth: Auth;
let emails: EmailPayload[];
let userId: string;
let signUpHeaders: Headers;

const cookieOf = (headers: Headers) => new Headers({ cookie: headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") });
const suspend = () => db.update(user).set({ suspendedAt: new Date(), suspendedReason: "Spam", suspendedBy: "admin" }).where(eq(user.id, userId));
const makeAdmin = () => db.update(user).set({ isAdmin: true }).where(eq(user.id, userId));
const actorNow = () => actorFromHeaders({ auth, headers: signUpHeaders, now: Date.now() });
const sessionCount = () => db.$count(session);

interface PostOptions {
  path: string;
  body: object;
  headers?: Headers;
}

/** The way the browser calls Better Auth: over HTTP, through every hook. Turnstile always says yes here. */
async function post(options: PostOptions) {
  const { path, body, headers = new Headers() } = options;
  const all = new Headers(headers);
  for (const [name, value] of Object.entries({ "content-type": "application/json", "origin": TEST_AUTH_BASE_URL, "x-captcha-response": "good" })) all.set(name, value);
  const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth${path}`, { method: "POST", headers: all, body: JSON.stringify(body) }));
  return { status: response.status, body: (await response.json()) as { code?: string }, cookies: response.headers.getSetCookie() };
}

const signIn = (options: { email?: string; password?: string } = {}) => post({ path: "/sign-in/email", body: { email: EMAIL, password: PASSWORD, ...options } });
const askReset = (email: string) => post({ path: "/request-password-reset", body: { email, redirectTo: "/reset-password" } });

/** A session made the way every sign-in method makes one, Google's callback included. */
async function createSessionDirectly() {
  const { internalAdapter } = await auth.$context;
  return internalAdapter.createSession(userId);
}

beforeEach(async () => {
  ({ db } = await createTestDb());
  emails = [];
  auth = createTestAuth({ db, emails });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
  const { headers, response } = await auth.api.signUpEmail({ body: { email: EMAIL, password: PASSWORD, name: "Person" }, returnHeaders: true });
  userId = response.user.id;
  signUpHeaders = cookieOf(headers);
  emails.length = 0;
  return () => vi.unstubAllGlobals();
});

describe("a suspended user", () => {
  it("can't sign in, and is told why only after the right password", async () => {
    await suspend();
    const before = await sessionCount();
    expect(await signIn()).toMatchObject({ status: 403, body: { code: ACCOUNT_SUSPENDED }, cookies: [] });
    expect(await signIn({ password: "not the password" })).toMatchObject({ status: 401, body: { code: "INVALID_EMAIL_OR_PASSWORD" } });
    expect(await sessionCount()).toBe(before);
  });

  it("gets no session from any other sign-in method", async () => {
    await suspend();
    await expect(createSessionDirectly()).rejects.toMatchObject({ body: { code: ACCOUNT_SUSPENDED } });
  });

  it("is a visitor with a session that is still there, and the row goes", async () => {
    expect(await actorNow()).toMatchObject({ kind: "user", userId });
    await suspend();
    expect(await actorNow()).toEqual({ kind: "visitor" });
    expect(await sessionCount()).toBe(0);
  });

  it("can't use Better Auth's own endpoints with such a session", async () => {
    await suspend();
    expect(await post({ path: "/update-user", body: { name: "Renamed" }, headers: signUpHeaders })).toMatchObject({ status: 401 });
    expect(await sessionCount()).toBe(0);
  });

  it("is refused by readSession itself, should Better Auth's own endpoint ever let the session through", async () => {
    const found = await auth.api.getSession({ headers: signUpHeaders });
    const through = (suspendedAt: Date | null) => {
      const api = { getSession: async () => ({ ...found!, user: { ...found!.user, suspendedAt } }) };
      return readSession({ auth: { ...auth, api } as unknown as Auth, headers: signUpHeaders, now: Date.now() });
    };
    expect(await through(null)).toMatchObject({ user: { id: userId } });
    expect(await through(new Date())).toBeNull();
    expect(await sessionCount()).toBe(0);
  });

  it("signs in again once the suspension is lifted", async () => {
    await suspend();
    await db.update(user).set({ suspendedAt: null, suspendedReason: null, suspendedBy: null }).where(eq(user.id, userId));
    expect((await signIn()).status).toBe(200);
  });

  it("sessionHasEnded lets only a null suspended_at live: a missing field ends the session", () => {
    const live = { absoluteExpiresAt: new Date(2000), now: 1000 };
    expect(sessionHasEnded({ ...live, suspendedAt: null })).toBe(false);
    for (const suspendedAt of [new Date(500), undefined, 0, ""]) expect(sessionHasEnded({ ...live, suspendedAt }), String(suspendedAt)).toBe(true);
    for (const absoluteExpiresAt of [new Date(1000), null, undefined, "soon"]) expect(sessionHasEnded({ now: 1000, suspendedAt: null, absoluteExpiresAt }), String(absoluteExpiresAt)).toBe(true);
  });
});

describe("an admin signs in with Google only", () => {
  it("the right password gets exactly what a wrong one gets, in any letter case", async () => {
    const wrong = await signIn({ password: "not the password" });
    await makeAdmin();
    const before = await sessionCount();
    expect(await signIn()).toEqual(wrong);
    expect(await signIn({ email: "Person@Example.com" })).toEqual(wrong);
    expect(wrong.status).toBe(401);
    expect(await sessionCount()).toBe(before);
  });

  it("the server's own call is refused too", async () => {
    await makeAdmin();
    await expect(auth.api.signInEmail({ body: { email: EMAIL, password: PASSWORD } })).rejects.toMatchObject({ body: { code: "INVALID_EMAIL_OR_PASSWORD" } });
  });

  it("a reset request gets the usual answer and sends nothing", async () => {
    const usual = await askReset(EMAIL);
    expect(usual.status).toBe(200);
    expect(emails).toHaveLength(1);
    await makeAdmin();
    expect(await askReset(EMAIL)).toEqual(usual);
    expect(await askReset("PERSON@example.com")).toEqual(usual);
    expect(emails).toHaveLength(1);
  });

  it("other sign-in methods, and a session from before, work as always", async () => {
    await makeAdmin();
    expect(await actorNow()).toMatchObject({ kind: "user", isAdmin: true });
    expect(await createSessionDirectly()).toMatchObject({ userId });
  });
});

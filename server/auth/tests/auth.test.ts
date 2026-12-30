import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actorFromHeaders } from "#server/auth/actor";
import { createAuth, SESSION_ABSOLUTE_MS, SESSION_IDLE_SECONDS } from "#server/auth/auth";
import type { Auth, CreateAuthOptions } from "#server/auth/auth";
import { pointEvents } from "#server/db/schema/points";
import { profiles } from "#server/db/schema/profiles";
import { completeDocument, openLesson } from "#server/features/progress/progress.service";
import { buildLearnerCourse } from "#server/features/progress/tests/fixtures";
import { session, user, verification } from "#server/db/schema/auth";
import { accountEmailCounts, outboxMessages } from "#server/db/schema/outbox";
import { queueAccountEmail } from "#server/features/outbox";
import type { EmailPayload } from "#server/features/outbox";
import { collectEmails, signUpVerified } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import { insertTestAuthor } from "#server/testing/users";
import { emailHash } from "#server/utils/email-hash";
import type { Db } from "#server/utils/db";
import { createMemoryFileStore } from "#server/testing/files";

// The real Better Auth config (createAuth) on SQLite built from the real migrations.

const BASE_URL = "http://localhost:3000";
const START = Date.parse("2026-12-01T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = "correct horse battery";

let db: Db;
let auth: Auth;
let emails: EmailPayload[];

function makeAuth(overrides: Partial<CreateAuthOptions> = {}) {
  return createAuth({
    db,
    secret: "test-secret-test-secret-test-secret-123",
    baseURL: BASE_URL,
    turnstileSecretKey: overrides.turnstileSecretKey ?? "turnstile-test-secret",
    turnstileVerifyUrl: "https://turnstile.test/siteverify",
    dev: overrides.dev ?? true,
    google: { clientId: "google-client", clientSecret: "google-secret" },
    accountSignInLimit: overrides.accountSignInLimit ?? (async () => "allow"),
    queueEmail: overrides.queueEmail ?? collectEmails({ db, emails }),
  });
}

/** Turns a response's set-cookie headers into a request cookie header. */
function cookieHeaders(response: Headers) {
  const cookies = response.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
  return new Headers({ cookie: cookies });
}

interface SignUpOptions {
  email?: string;
  body?: Record<string, unknown>;
}

/** A new learner who chose a password with the emailed link: their session. */
async function signUp(options: SignUpOptions = {}) {
  const { email = "learner@example.com", body = {} } = options;
  return (await signUpVerified({ auth, db, email, password: PASSWORD, body })).headers;
}

interface AuthRequestOptions {
  path: string;
  cookies: Headers;
  init?: { method?: string; body?: unknown };
}

/** Sends a request with the cookie from signUp, the way the browser calls Better Auth's endpoints. */
function authRequest(options: AuthRequestOptions) {
  const { path, cookies, init = {} } = options;
  const { method = "GET", body } = init;
  return auth.handler(new Request(`${BASE_URL}/api/auth${path}`, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, cookie: cookies.get("cookie") ?? "" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
}

/** A session used every day since sign-up: the idle limit kept moving, now it is 30 days old. */
async function ageSessionPastAbsoluteLimit() {
  const now = START + SESSION_ABSOLUTE_MS + 1000;
  await db.update(session).set({ expiresAt: new Date(now + DAY) });
  vi.setSystemTime(now);
}

interface PostJsonOptions {
  path: string;
  body: unknown;
  headers?: Record<string, string>;
}

function postJson(options: PostJsonOptions) {
  const { path, body, headers = {} } = options;
  return auth.handler(new Request(`${BASE_URL}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE_URL, ...headers },
    body: JSON.stringify(body),
  }));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  ({ db } = await createTestDb());
  emails = [];
  auth = makeAuth();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sign-up", () => {
  it("makes the user, their profile and an email with a link to choose the password; the user is not an author", async () => {
    const headers = await signUp();
    const actor = await actorFromHeaders({ auth, headers, now: Date.now() });
    expect(actor).toMatchObject({ kind: "user", emailVerified: true, isAdmin: false, isAuthor: false });

    const profile = await db.select().from(profiles).get();
    expect(profile?.nickname).toMatch(/^Learner\d{4}$/);

    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: "learner@example.com", subject: "Choose your password" });
    expect(emails[0]?.text).toContain(`${BASE_URL}/api/auth/reset-password/choose-`);
    expect(emails[0]?.text).toContain("The link works for 24 hours.");
    expect(emails[0]?.text).toContain("If you didn't sign up, don't choose a password. We'll delete the sign-up.");
  });

  it("is_admin and author_status can't be set by sign-up", async () => {
    // Better Auth 1.7 drops an input: false field: the account is made, without the flag.
    const headers = await signUp({
      email: "sneaky@example.com",
      body: { isAdmin: true, authorStatus: "active", is_admin: 1, isAuthor: true },
    });
    const row = await db.select({ isAdmin: user.isAdmin, authorStatus: user.authorStatus }).from(user).where(eq(user.email, "sneaky@example.com")).get();
    expect(row).toEqual({ isAdmin: false, authorStatus: "none" });
    expect(await actorFromHeaders({ auth, headers, now: Date.now() })).toMatchObject({ kind: "user", isAdmin: false, isAuthor: false });
  });

  it("author_status and is_admin on the user row give their access on the next request", async () => {
    const headers = await signUp();
    expect(await actorFromHeaders({ auth, headers, now: Date.now() })).toMatchObject({ isAdmin: false, isAuthor: false, canApplyAsAuthor: true });
    await db.update(user).set({ authorStatus: "active" });
    expect(await actorFromHeaders({ auth, headers, now: Date.now() })).toMatchObject({ isAdmin: false, isAuthor: true, canApplyAsAuthor: false });
    await db.update(user).set({ authorStatus: "revoked", isAdmin: true });
    expect(await actorFromHeaders({ auth, headers, now: Date.now() })).toMatchObject({ isAdmin: true, isAuthor: false, canApplyAsAuthor: false });
  });

  it("verifying the email pays a lesson finished before it, once, with no streak day", async () => {
    // Nobody can learn before verifying any more (decision 0091): this is an account from before that.
    const { user: { id: userId } } = await auth.api.signUpEmail({ body: { email: "learner@example.com", password: PASSWORD, name: "Learner" } });
    const actor = { kind: "user" as const, userId, emailVerified: false, isAdmin: false, isAuthor: false };
    await insertTestAuthor({ db });
    const course = await buildLearnerCourse({ db, key: "verify-replay" });
    await openLesson({ files: createMemoryFileStore().store, db, actor, courseId: course.courseId, lessonId: course.documentId, now: Date.now() });
    await completeDocument({ db, actor, lessonId: course.documentId, now: Date.now() });
    expect(await db.select().from(pointEvents).all()).toEqual([]);

    const token = /reset-password\/([^?]+)/.exec(emails[0]?.text ?? "")![1];
    const verify = () => postJson({ path: "/reset-password", body: { token, newPassword: PASSWORD } });
    const answer = await verify();
    expect(answer.status).toBe(200);
    expect(await actorFromHeaders({ auth, headers: cookieHeaders(answer.headers), now: Date.now() })).toMatchObject({ userId, emailVerified: true });
    // The link works once, so a second save pays nothing more.
    expect((await verify()).status).toBe(400);

    const rows = await db.select({ userId: pointEvents.userId, reason: pointEvents.reason, itemKey: pointEvents.itemKey, points: pointEvents.points }).from(pointEvents).all();
    expect(rows).toEqual([{ userId: actor.userId, reason: "lesson_done", itemKey: course.documentId, points: 5 }]);
  });

  it("a password reset request queues the reset email", async () => {
    await signUp();
    emails.length = 0;
    await auth.api.requestPasswordReset({ body: { email: "learner@example.com", redirectTo: "/reset-password" } });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ subject: "Reset your password" });
  });
});

describe("session limits", () => {
  it("a session ends after the idle limit", async () => {
    const headers = await signUp();
    vi.setSystemTime(START + SESSION_IDLE_SECONDS * 1000 - 60_000);
    expect((await actorFromHeaders({ auth, headers, now: Date.now() })).kind).toBe("user");

    // Used just now, so the idle limit moved forward; then left alone past it.
    vi.setSystemTime(Date.now() + SESSION_IDLE_SECONDS * 1000 + 1000);
    expect((await actorFromHeaders({ auth, headers, now: Date.now() })).kind).toBe("visitor");
  });

  it("a session used every day still ends at the absolute limit, and its row is deleted", async () => {
    const headers = await signUp();
    for (let time = START + DAY; time < START + SESSION_ABSOLUTE_MS; time += DAY) {
      vi.setSystemTime(time);
      expect((await actorFromHeaders({ auth, headers, now: time })).kind).toBe("user");
    }
    vi.setSystemTime(START + SESSION_ABSOLUTE_MS);
    expect((await actorFromHeaders({ auth, headers, now: Date.now() })).kind).toBe("visitor");
    expect(await db.select().from(session).all()).toHaveLength(0);
  });

  it("no cookie means a visitor", async () => {
    expect(await actorFromHeaders({ auth, headers: new Headers(), now: Date.now() })).toEqual({ kind: "visitor" });
  });

  it("session cookies are HttpOnly", async () => {
    await signUp({ email: "c@example.com" });
    const { headers } = await auth.api.signInEmail({ body: { email: "c@example.com", password: PASSWORD }, returnHeaders: true });
    const tokenCookie = headers.getSetCookie().find((cookie) => cookie.includes("session_token"));
    expect(tokenCookie).toMatch(/HttpOnly/i);
  });
});

describe("absolute limit on every auth endpoint", () => {
  it("before the limit, the session can update the user", async () => {
    const cookies = await signUp();
    const response = await authRequest({
      path: "/update-user",
      cookies,
      init: { method: "POST", body: { name: "Renamed" } },
    });
    expect(response.status).toBe(200);
    expect((await db.select({ name: user.name }).from(user).get())?.name).toBe("Renamed");
  });

  it("a session past 30 days can't update the user, and its row is deleted", async () => {
    const cookies = await signUp();
    await ageSessionPastAbsoluteLimit();

    const response = await authRequest({
      path: "/update-user",
      cookies,
      init: { method: "POST", body: { name: "Renamed" } },
    });
    expect(response.status).toBe(401);
    expect((await db.select({ name: user.name }).from(user).get())?.name).toBe("Learner");
    expect(await db.select().from(session).all()).toHaveLength(0);
  });

  it.each([
    { path: "/list-sessions", method: "GET", body: undefined },
    { path: "/change-password", method: "POST", body: { currentPassword: PASSWORD, newPassword: "another long password" } },
  ])("a session past 30 days is refused by $path", async ({ path, method, body }) => {
    const cookies = await signUp();
    await ageSessionPastAbsoluteLimit();

    const response = await authRequest({ path, cookies, init: { method, body } });
    expect(response.status).toBe(401);
    expect(await db.select().from(session).all()).toHaveLength(0);
  });

  it("get-session reports no session past 30 days", async () => {
    const cookies = await signUp();
    await ageSessionPastAbsoluteLimit();

    const response = await authRequest({ path: "/get-session", cookies });
    expect(await response.json()).toBeNull();
    expect(await db.select().from(session).all()).toHaveLength(0);
  });

  it("update-user refuses is_admin and author_status and leaves them off", async () => {
    const cookies = await signUp();
    const response = await authRequest({
      path: "/update-user",
      cookies,
      init: { method: "POST", body: { isAdmin: true, authorStatus: "active" } },
    });
    expect(response.status).toBe(400);
    expect(await db.select({ isAdmin: user.isAdmin, authorStatus: user.authorStatus }).from(user).get()).toEqual({ isAdmin: false, authorStatus: "none" });
  });
});

describe("Turnstile", () => {
  const signUpBody = { email: "bot@example.com", password: PASSWORD, name: "Bot" };

  it("sign-up without a token is refused", async () => {
    const response = await postJson({ path: "/sign-up/email", body: signUpBody });
    expect(response.status).toBe(400);
    expect(await db.select().from(user).all()).toHaveLength(0);
  });

  it("sign-up with a token Turnstile rejects is refused", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false, "error-codes": ["invalid-input-response"] })));
    const response = await postJson({ path: "/sign-up/email", body: signUpBody, headers: { "x-captcha-response": "bad" } });
    expect(response.status).toBe(403);
    expect(await db.select().from(user).all()).toHaveLength(0);
  });

  it("sign-up with a token Turnstile accepts goes ahead", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
    const response = await postJson({
      path: "/sign-up/email",
      body: signUpBody,
      headers: { "x-captcha-response": "good" },
    });
    expect(response.status).toBe(200);
    expect(await db.select().from(user).all()).toHaveLength(1);
  });

  it("password reset requests need a token too", async () => {
    const response = await postJson({
      path: "/request-password-reset",
      body: { email: "x@example.com", redirectTo: "/reset-password" },
    });
    expect(response.status).toBe(400);
  });

  it("resending the verification email needs a token too", async () => {
    await signUp();
    emails.length = 0;
    const response = await postJson({ path: "/send-verification-email", body: { email: "learner@example.com" } });
    expect(response.status).toBe(400);
    expect(emails).toHaveLength(0);
  });

  it("a missing secret key refuses instead of turning protection off", async () => {
    auth = makeAuth({ turnstileSecretKey: "" });
    const response = await postJson({ path: "/sign-up/email", body: signUpBody, headers: { "x-captcha-response": "any" } });
    expect(response.status).toBe(500);
    expect(await db.select().from(user).all()).toHaveLength(0);
  });
});

describe("Google sign-in state", () => {
  const start = () => postJson({ path: "/sign-in/social", body: { provider: "google", callbackURL: "/settings", errorCallbackURL: "/sign-in" } });
  const callback = (options: { state: string; cookie?: string }) => {
    const { state, cookie = "" } = options;
    return auth.handler(new Request(`${BASE_URL}/api/auth/callback/google?code=code&state=${state}`, { headers: { cookie } }));
  };
  const stateOf = async (response: Response) => new URL(((await response.json()) as { url: string }).url).searchParams.get("state")!;

  it("starting a sign-in writes no row, and the state cookie has the app's cookie attributes", async () => {
    auth = makeAuth({ dev: false });
    const response = await start();
    expect(response.status).toBe(200);
    expect(await db.select().from(verification).all()).toEqual([]);
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/^__Secure-better-auth\.oauth_state=/);
    for (const attribute of [/; HttpOnly/i, /; Secure/i, /; SameSite=Lax/i]) expect(cookies[0]).toMatch(attribute);
  });

  it("a callback goes on to Google only with the state of the same browser's cookie", async () => {
    const google = vi.fn(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    vi.stubGlobal("fetch", google);
    const response = await start();
    const cookie = cookieHeaders(response.headers).get("cookie")!;
    const state = await stateOf(response);

    const refused = [{ state }, { state: "another-state", cookie }, { state: "", cookie }];
    for (const attempt of refused) {
      const answer = await callback(attempt);
      expect(answer.status).toBe(302);
      expect(answer.headers.get("location")).toMatch(/[?&]error=state_(mismatch|not_found)/);
    }
    expect(google).not.toHaveBeenCalled();

    await callback({ state, cookie });
    expect(google).toHaveBeenCalled();
    expect(await db.select().from(session).all()).toEqual([]);
  });
});

describe("password sign-in limits", () => {
  interface SignInOptions {
    email?: string;
    password?: string;
    ip?: string;
  }

  function signIn(options: SignInOptions = {}) {
    const { email = "learner@example.com", password = PASSWORD, ip = "203.0.113.1" } = options;
    return postJson({ path: "/sign-in/email", body: { email, password }, headers: { "x-captcha-response": "good", "cf-connecting-ip": ip } });
  }

  /** RATE_LIMIT_ACCOUNT's 10 a minute, without the minute. */
  function tenPerAccount() {
    const counts = new Map<string, number>();
    const limit = vi.fn(async (key: string) => {
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return count > 10 ? ("limited" as const) : ("allow" as const);
    });
    return { counts, limit };
  }

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
  });

  it("needs a Turnstile token, and a try without one doesn't count against the account", async () => {
    const { limit } = tenPerAccount();
    auth = makeAuth({ accountSignInLimit: limit });
    await signUp();
    const response = await postJson({ path: "/sign-in/email", body: { email: "learner@example.com", password: PASSWORD } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "MISSING_RESPONSE" });
    expect(limit).not.toHaveBeenCalled();
    expect((await signIn()).status).toBe(200);
  });

  it("the 11th try for one account is refused from another IP and in another spelling, and another account isn't", async () => {
    const { counts, limit } = tenPerAccount();
    auth = makeAuth({ accountSignInLimit: limit });
    await signUp();
    await signUp({ email: "other@example.com" });
    for (let index = 0; index < 10; index += 1) expect((await signIn({ password: "a wrong password", ip: `203.0.113.${index}` })).status).toBe(401);

    const refused = await signIn({ email: "Learner@Example.com", ip: "198.51.100.9" });
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect(refused.headers.getSetCookie()).toEqual([]);
    expect((await signIn({ email: "other@example.com" })).status).toBe(200);
    expect([...counts.keys()]).toEqual([await emailHash("learner@example.com"), await emailHash("other@example.com")]);
    expect([...counts.keys()].join()).not.toContain("@");
  });

  it("answers the same over the limit for an account, an admin's and an address with no account", async () => {
    auth = makeAuth({ accountSignInLimit: tenPerAccount().limit });
    await signUp();
    await signUp({ email: "admin@example.com" });
    await db.update(user).set({ isAdmin: true }).where(eq(user.email, "admin@example.com"));
    const answers = [];
    for (const email of ["learner@example.com", "admin@example.com", "nobody@example.com"]) {
      for (let index = 0; index < 10; index += 1) await signIn({ email, password: "a wrong password" });
      const response = await signIn({ email, password: "a wrong password" });
      answers.push({ status: response.status, body: await response.json() });
    }
    expect(answers[0]).toMatchObject({ status: 429, body: { code: "RATE_LIMITED" } });
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it("refuses with 503 when the limiter can't answer", async () => {
    auth = makeAuth({ accountSignInLimit: async () => "unavailable" });
    await signUp();
    expect((await signIn()).status).toBe(503);
  });
});

describe("account emails a day", () => {
  const askReset = (email = "learner@example.com") =>
    postJson({ path: "/request-password-reset", body: { email, redirectTo: "/reset-password" }, headers: { "x-captcha-response": "good" } });

  it("the sixth of the day to one address isn't queued, verification and reset together, and the answer stays the same", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
    auth = makeAuth({ queueEmail: async (queued) => { await queueAccountEmail({ db, ...queued, now: Date.now() }); } });
    await signUp();
    const answers = [];
    for (let index = 0; index < 5; index += 1) {
      const response = await askReset();
      answers.push({ status: response.status, body: await response.json() });
    }
    expect(await db.$count(outboxMessages)).toBe(5);
    expect(answers[4]).toEqual(answers[0]);
    expect(await db.select().from(accountEmailCounts).all()).toEqual([{ addressHash: await emailHash("learner@example.com"), day: "2026-12-01", queued: 5 }]);

    await signUp({ email: "other@example.com" });
    expect(await db.$count(outboxMessages)).toBe(6);
    vi.setSystemTime(START + DAY);
    await askReset();
    expect(await db.$count(outboxMessages)).toBe(7);
  });
});

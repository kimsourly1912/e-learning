import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actorFromHeaders } from "#server/auth/actor";
import { markEmailVerified } from "#server/auth/account-rows";
import type { Auth } from "#server/auth/auth";
import { account, session, user, verification } from "#server/db/schema/auth";
import { accountEmailCounts, outboxMessages } from "#server/db/schema/outbox";
import { queueAccountEmail } from "#server/features/outbox";
import type { EmailPayload } from "#server/features/outbox";
import { createTestAuth, signUpVerified, TEST_AUTH_BASE_URL } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import { emailHash } from "#server/utils/email-hash";
import type { Db } from "#server/utils/db";

// An address belongs to the person who can read its mail (decision 0091), on the real Better Auth config: nobody signs in
// before verifying, and a new sign-up or a Google sign-in replaces an account nobody verified.

const EMAIL = "person@example.com";
const FIRST = "the first password";
const SECOND = "the second password";
const START = Date.parse("2026-12-30T03:00:00Z");

let db: Db;
let auth: Auth;
let emails: EmailPayload[];

interface PostOptions {
  path: string;
  body: object;
}

async function post(options: PostOptions) {
  const { path, body } = options;
  const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "origin": TEST_AUTH_BASE_URL, "x-captcha-response": "good" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: (await response.json()) as { code?: string; user?: { id: string } }, cookies: response.headers.getSetCookie() };
}

const signUp = (password: string, more: object = {}) => post({ path: "/sign-up/email", body: { email: EMAIL, password, name: "Learner", ...more } });
const signIn = (password: string) => post({ path: "/sign-in/email", body: { email: EMAIL, password } });
const askReset = () => post({ path: "/request-password-reset", body: { email: EMAIL, redirectTo: "/reset-password" } });
const currentUser = () => db.select().from(user).where(eq(user.email, EMAIL)).get();
const cookieOf = (cookies: string[]) => new Headers({ cookie: cookies.map((value) => value.split(";")[0]).join("; ") });
const actorOf = (headers: Headers) => actorFromHeaders({ auth, headers, now: Date.now() });

/** The first link in an email. */
const linkIn = (email: EmailPayload | undefined) => /https?:\/\/\S+/.exec(email?.text ?? "")![0];

async function open(link: string) {
  const response = await auth.handler(new Request(link));
  return { location: response.headers.get("location") ?? "", cookies: response.headers.getSetCookie() };
}

/** An answer without what is new in every answer. */
function comparable(answer: Awaited<ReturnType<typeof signUp>>) {
  return { ...answer, body: { ...answer.body, user: { ...answer.body.user, id: "id" } } };
}

interface GoogleSignInOptions {
  email?: string;
  emailVerified?: boolean;
}

/** Google sign-in from its start to the callback's redirect. Google's token answer is a stand-in. */
async function googleSignIn(options: GoogleSignInOptions = {}) {
  const { email = EMAIL, emailVerified = true } = options;
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const idToken = `${part({ alg: "RS256" })}.${part({ sub: "google-person", email, email_verified: emailVerified, name: "Person" })}.signature`;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ access_token: "access", id_token: idToken, token_type: "Bearer", expires_in: 3600 })));
  const start = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/sign-in/social`, {
    method: "POST",
    headers: { "content-type": "application/json", "origin": TEST_AUTH_BASE_URL },
    body: JSON.stringify({ provider: "google", callbackURL: "/settings", errorCallbackURL: "/sign-in" }),
  }));
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state")!;
  const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/callback/google?code=code&state=${state}`, { headers: cookieOf(start.headers.getSetCookie()) }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
  return { location: response.headers.get("location") ?? "", cookies: response.headers.getSetCookie() };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  ({ db } = await createTestDb());
  emails = [];
  auth = createTestAuth({ db, emails });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("before the address is verified", () => {
  it("a sign-up makes no session, and the right password is refused with a code of its own", async () => {
    expect(await signUp(FIRST)).toMatchObject({ status: 200, body: { token: null }, cookies: [] });
    expect(await signIn(FIRST)).toMatchObject({ status: 403, body: { code: "EMAIL_NOT_VERIFIED" }, cookies: [] });
    expect(await signIn("a wrong password")).toMatchObject({ status: 401, body: { code: "INVALID_EMAIL_OR_PASSWORD" } });
    expect(await db.$count(session)).toBe(0);
  });

  it("a session made earlier is refused, on /rpc and on Better Auth's own endpoints, and its row goes", async () => {
    const { userId, headers } = await signUpVerified({ auth, email: EMAIL, password: FIRST });
    expect(await actorOf(headers)).toMatchObject({ kind: "user", userId });
    await db.update(user).set({ emailVerified: false });
    const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/list-sessions`, { headers }));
    expect(response.status).toBe(401);
    expect(await db.$count(session)).toBe(0);
    expect(await actorOf(headers)).toEqual({ kind: "visitor" });
  });

  it("the emailed link verifies, signs in and goes to its callback address", async () => {
    await signUp(FIRST, { callbackURL: "/verify-email?verified=1&returnTo=%2Fcourses" });
    const { location, cookies } = await open(linkIn(emails[0]));
    expect(location).toBe("/verify-email?verified=1&returnTo=%2Fcourses");
    expect(await actorOf(cookieOf(cookies))).toMatchObject({ kind: "user", emailVerified: true });
    expect((await signIn(FIRST)).status).toBe(200);
  });

  it("a finished password reset verifies the address, and the account works", async () => {
    await signUp(FIRST);
    await askReset();
    const { token } = /reset-password\/(?<token>[^?]+)/.exec(emails[1]!.text)!.groups!;
    expect((await post({ path: "/reset-password", body: { token, newPassword: SECOND } })).status).toBe(200);
    expect(await currentUser()).toMatchObject({ emailVerified: true });
    expect((await signIn(SECOND)).status).toBe(200);
    expect((await signIn(FIRST)).status).toBe(401);
  });

  it("asking for a new link answers the same with and without an account, and emails only one that waits", async () => {
    const ask = (email: string) => post({ path: "/send-verification-email", body: { email } });
    await signUp(FIRST);
    emails.length = 0;
    const waiting = await ask(EMAIL);
    expect(waiting.status).toBe(200);
    expect(await ask("nobody@example.com")).toEqual(waiting);
    expect(emails.map((email) => email.to)).toEqual([EMAIL]);
  });
});

describe("a sign-up for an address that has an account", () => {
  it("answers like a new one, changes nothing and tells the owner by email, when the account is verified", async () => {
    const fresh = await signUp(FIRST);
    await open(linkIn(emails[0]));
    const before = { user: await currentUser(), accounts: await db.select().from(account).all() };
    emails.length = 0;

    expect(comparable(await signUp(SECOND))).toEqual(comparable(fresh));
    expect({ user: await currentUser(), accounts: await db.select().from(account).all() }).toEqual(before);
    expect((await signIn(SECOND)).status).toBe(401);
    expect((await signIn(FIRST)).status).toBe(200);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: EMAIL, subject: "You already have an account" });
    for (const path of ["/sign-in", "/reset-password"]) expect(emails[0]!.text).toContain(`${TEST_AUTH_BASE_URL}${path}\n`);
  });

  it("replaces one nobody verified: the first password, link and reset stop working, the second ones work", async () => {
    const first = await signUp(FIRST);
    await askReset();
    const old = await currentUser();
    const second = await signUp(SECOND);
    expect(comparable(second)).toEqual(comparable(first));

    const replaced = await currentUser();
    expect(replaced!.id).not.toBe(old!.id);
    expect(await db.$count(user)).toBe(1);
    expect(await db.$count(verification)).toBe(0);

    const stale = await open(linkIn(emails[0]));
    expect(stale.location).toContain("error=INVALID_TOKEN");
    expect(stale.cookies).toEqual([]);
    expect(await currentUser()).toMatchObject({ emailVerified: false });

    expect((await open(linkIn(emails[2]))).cookies).not.toEqual([]);
    expect(await currentUser()).toMatchObject({ id: replaced!.id, emailVerified: true });
    expect((await signIn(FIRST)).status).toBe(401);
    expect((await signIn(SECOND)).status).toBe(200);
  });

  it("finds the account in any letter case", async () => {
    await signUp(FIRST);
    await signUp(SECOND, { email: "Person@Example.com" });
    await open(linkIn(emails[1]));
    expect((await signIn(FIRST)).status).toBe(401);
    expect((await signIn(SECOND)).status).toBe(200);
  });

  it.each([
    { name: "a password that is too short", more: { password: "short" } },
    { name: "a password that is too long", more: { password: "x".repeat(129) } },
    { name: "no name", more: { name: undefined } },
    { name: "a field of the wrong type", more: { rememberMe: "yes" } },
    { name: "a field only the server sets", more: { suspendedReason: "x" } },
  ])("removes nothing when Better Auth refuses the body: $name", async ({ more }) => {
    await signUp(FIRST);
    const before = await currentUser();
    expect((await signUp(SECOND, more)).status).toBeGreaterThanOrEqual(400);
    expect(await currentUser()).toEqual(before);
  });

  it("needs the Turnstile check before anything is removed", async () => {
    await signUp(FIRST);
    const before = await currentUser();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false })));
    expect((await signUp(SECOND)).status).toBe(403);
    expect(await currentUser()).toEqual(before);
  });

  it("changes nothing once the address had its emails for today, so the last link keeps working", async () => {
    auth = createTestAuth({ db, queueEmail: async (payload) => { await queueAccountEmail({ db, payload, now: Date.now() }); } });
    const first = await signUp(FIRST);
    const before = await currentUser();
    const [message] = await db.select().from(outboxMessages).all();
    await db.update(accountEmailCounts).set({ queued: 5 }).where(eq(accountEmailCounts.addressHash, await emailHash(EMAIL)));

    expect(comparable(await signUp(SECOND))).toEqual(comparable(first));
    expect(await currentUser()).toEqual(before);
    expect(await db.select().from(outboxMessages).all()).toEqual([message]);
    expect((await open(linkIn(JSON.parse(message!.payloadJson) as EmailPayload))).cookies).not.toEqual([]);
    expect((await signIn(FIRST)).status).toBe(200);
  });

  it("a link opened while its account is being replaced verifies nothing", async () => {
    await signUp(FIRST);
    const { internalAdapter } = await auth.$context;
    // Better Auth has read the old account and checked the link's id; the replacement lands before it writes.
    const find = internalAdapter.findUserByEmail;
    vi.spyOn(internalAdapter, "findUserByEmail").mockImplementationOnce(async (...args) => {
      const found = await find(...args);
      await signUp(SECOND);
      return found;
    });
    expect((await open(linkIn(emails[0]))).cookies).toEqual([]);
    expect(await currentUser()).toMatchObject({ emailVerified: false });
  });
});

describe("Google sign-in for an address with a password account", () => {
  const providers = async () => (await db.select({ provider: account.providerId }).from(account).all()).map((row) => row.provider);

  it("replaces one nobody verified and doesn't link them, also when no email is left today", async () => {
    await signUp(FIRST);
    const old = await currentUser();
    await db.insert(accountEmailCounts).values({ addressHash: await emailHash(EMAIL), day: "2026-12-30", queued: 5 });
    const { location, cookies } = await googleSignIn();
    expect(location).toBe("/settings");
    expect(await actorOf(cookieOf(cookies))).toMatchObject({ kind: "user", emailVerified: true });
    expect((await currentUser())!.id).not.toBe(old!.id);
    expect(await providers()).toEqual(["google"]);
    expect((await signIn(FIRST)).status).toBe(401);
    expect((await open(linkIn(emails[0]))).cookies).toEqual([]);
  });

  it("keeps a verified one and links to it", async () => {
    const { userId } = await signUpVerified({ auth, email: EMAIL, password: FIRST });
    expect((await googleSignIn()).location).toBe("/settings");
    expect((await currentUser())!.id).toBe(userId);
    expect((await providers()).sort()).toEqual(["credential", "google"]);
    expect((await signIn(FIRST)).status).toBe(200);
  });

  it("replaces nothing when Google hasn't verified the address", async () => {
    await signUp(FIRST);
    const before = await currentUser();
    expect((await googleSignIn({ emailVerified: false })).location).toBe("/sign-in?error=account_not_linked");
    expect(await currentUser()).toEqual(before);
  });

  it("gives a new account no session when Google hasn't verified the address, and emails our link", async () => {
    expect((await googleSignIn({ emailVerified: false })).location).toBe("/sign-in?error=email_not_verified");
    expect(await db.$count(session)).toBe(0);
    expect(emails.map((email) => email.subject)).toEqual(["Verify your email"]);
  });

  it("leaves a suspended one, which stays suspended", async () => {
    await signUp(FIRST);
    await db.update(user).set({ suspendedAt: new Date(), suspendedReason: "Spam", suspendedBy: "admin" });
    const before = await currentUser();
    expect((await googleSignIn()).location).toBe("/sign-in?error=account_not_linked");
    await signUp(SECOND);
    expect(await currentUser()).toEqual(before);
  });
});

it("marking an email verified says whether the account is still there, and may run twice", async () => {
  await signUp(FIRST);
  const { id: userId } = (await currentUser())!;
  expect(await markEmailVerified({ db, userId, now: START })).toBe(true);
  expect(await markEmailVerified({ db, userId, now: START })).toBe(true);
  expect(await markEmailVerified({ db, userId: "gone", now: START })).toBe(false);
});

import { createEmailVerificationToken } from "better-auth/api";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actorFromHeaders } from "#server/auth/actor";
import type { Auth } from "#server/auth/auth";
import { account, session, user, verification } from "#server/db/schema/auth";
import { accountEmailCounts, outboxMessages } from "#server/db/schema/outbox";
import { deleteOldUnverifiedAccounts } from "#server/features/accounts";
import { queueAccountEmail } from "#server/features/outbox";
import type { EmailPayload } from "#server/features/outbox";
import { createTestAuth, signUpVerified, TEST_AUTH_BASE_URL } from "#server/testing/auth";
import { createTestDb } from "#server/testing/db";
import { emailHash } from "#server/utils/email-hash";
import type { Db } from "#server/utils/db";
import { ACCOUNT_SUSPENDED } from "#shared/auth";

// An address belongs to the person who can read its mail (decisions 0091 and 0092), on the real Better Auth config: only a
// password saved with the emailed link opens a new account, and Google replaces an account nobody verified.

const EMAIL = "person@example.com";
const FIRST = "the first password";
const SECOND = "the second password";
const CHOSEN = "the password chosen with the link";
const START = Date.parse("2026-12-30T03:00:00Z");
const HOUR = 60 * 60 * 1000;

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

/** Opens a "choose your password" link: where it leads, and the token the page gets. */
async function follow(link: string) {
  const { location, cookies } = await open(link);
  const page = new URL(location, TEST_AUTH_BASE_URL);
  return { page, cookies, token: page.searchParams.get("token") };
}

const save = (options: { token: string | null; password?: string }) => post({ path: "/reset-password", body: { token: options.token, newPassword: options.password ?? CHOSEN } });

/** Opens the link in an email and saves a password with it. */
async function choose(options: { email: EmailPayload | undefined; password?: string }) {
  const { email, password } = options;
  return save({ token: (await follow(linkIn(email))).token, password });
}

const askLink = (email = EMAIL) => post({ path: "/send-verification-email", body: { email, callbackURL: "/courses" } });

/** The real outbox, with its limit of 5 emails a day to one address. */
function useRealOutbox() {
  auth = createTestAuth({ db, queueEmail: async (queued) => { await queueAccountEmail({ db, ...queued, now: Date.now() }); } });
}

const queuedEmails = async () => (await db.select().from(outboxMessages).orderBy(outboxMessages.id).all()).map((row) => JSON.parse(row.payloadJson) as EmailPayload);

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

describe("a new account's password", () => {
  it("is never one sent with the sign-up: that one signs in neither before nor after the link", async () => {
    expect(await signUp(FIRST)).toMatchObject({ status: 200, body: { token: null }, cookies: [] });
    expect(await signIn(FIRST)).toMatchObject({ status: 401, body: { code: "INVALID_EMAIL_OR_PASSWORD" }, cookies: [] });
    expect((await choose({ email: emails[0] })).status).toBe(200);
    expect((await signIn(FIRST)).status).toBe(401);
    expect((await signIn(CHOSEN)).status).toBe(200);
  });

  it.each([{ password: undefined }, { password: "short" }, { password: 7 }, { password: { nested: true } }])("doesn't depend on what the sign-up sent: $password", async (more) => {
    expect((await signUp(FIRST, more)).status).toBe(200);
    expect(emails).toHaveLength(1);
  });

  it("is chosen by whoever opens a link, after two sign-ups, and nothing typed at either works", async () => {
    await signUp(FIRST);
    const { id } = (await currentUser())!;
    await signUp(SECOND, { email: "Person@Example.com" });
    expect(await db.$count(user)).toBe(1);
    expect((await currentUser())!.id).toBe(id);
    expect(emails.map((email) => email.subject)).toEqual(["Choose your password", "Choose your password"]);
    for (const password of [FIRST, SECOND]) expect((await signIn(password)).status).toBe(401);

    expect((await choose({ email: emails[1] })).status).toBe(200);
    for (const password of [FIRST, SECOND]) expect((await signIn(password)).status).toBe(401);
    expect((await signIn(CHOSEN)).status).toBe(200);
  });

  it("replaces one the account had before, and ends an older session", async () => {
    const { headers } = await signUpVerified({ auth, db, email: EMAIL, password: FIRST });
    await db.update(user).set({ emailVerified: false });
    emails.length = 0;
    await askLink();
    expect((await choose({ email: emails[0] })).status).toBe(200);
    expect((await signIn(FIRST)).status).toBe(401);
    expect(await actorOf(headers)).toEqual({ kind: "visitor" });
  });

  it("can still be chosen when earlier sign-ups used the day's 5 emails, and a sixth sign-up changes nothing", async () => {
    useRealOutbox();
    const answers = [];
    for (let index = 0; index < 5; index += 1) answers.push(comparable(await signUp(`${FIRST} ${index}`)));
    const before = { user: await currentUser(), links: await db.select().from(verification).all() };
    expect(before.links).toHaveLength(5);

    vi.setSystemTime(START + HOUR);
    const sixth = comparable(await signUp(SECOND));
    expect(Object.keys(sixth.body.user!)).toEqual(Object.keys(answers[0]!.body.user!));
    expect(sixth.status).toBe(200);
    expect({ user: await currentUser(), links: await db.select().from(verification).all() }).toEqual(before);
    const queued = await queuedEmails();
    expect(queued).toHaveLength(5);
    expect((await choose({ email: queued.at(-1) })).status).toBe(200);
    expect((await signIn(CHOSEN)).status).toBe(200);
    expect((await signIn(SECOND)).status).toBe(401);
  });

  it("needs the Turnstile check before a sign-up does anything", async () => {
    await signUp(FIRST);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false })));
    expect((await signUp(SECOND)).status).toBe(403);
    expect(emails).toHaveLength(1);
  });
});

describe("the emailed link", () => {
  it("changes nothing when it is only opened: no verified address, no session, and it still works", async () => {
    await signUp(FIRST);
    const before = await currentUser();
    for (let index = 0; index < 2; index += 1) {
      const { page, cookies, token } = await follow(linkIn(emails[0]));
      expect(await currentUser()).toMatchObject({ emailVerified: false });
      expect(await currentUser()).toEqual(before);
      expect(await db.$count(session)).toBe(0);
      expect(cookies).toEqual([]);
      expect(page.pathname).toBe("/verify-email");
      expect(token).toBeTruthy();
    }
    expect((await choose({ email: emails[0] })).status).toBe(200);
  });

  it("verifies and signs in when the password is saved", async () => {
    await signUp(FIRST);
    const { status, cookies } = await choose({ email: emails[0] });
    expect(status).toBe(200);
    expect(await actorOf(cookieOf(cookies))).toMatchObject({ kind: "user", emailVerified: true });
    expect(await db.$count(session)).toBe(1);
  });

  it.each([
    { from: "a sign-up", ask: () => signUp(FIRST, { callbackURL: "/courses?tab=1" }), returnTo: "/courses?tab=1" },
    { from: "a second sign-up", ask: async () => { await signUp(FIRST); emails.length = 0; await signUp(SECOND, { callbackURL: "/courses?tab=1" }); }, returnTo: "/courses?tab=1" },
    { from: "a new link", ask: async () => { await signUp(FIRST); emails.length = 0; await askLink(); }, returnTo: "/courses" },
    { from: "a sign-up with a full address", ask: () => signUp(FIRST, { callbackURL: `${TEST_AUTH_BASE_URL}/courses` }), returnTo: "/" },
  ])("keeps the way back from $from", async ({ ask, returnTo }) => {
    await ask();
    expect((await follow(linkIn(emails[0]))).page.searchParams.get("returnTo")).toBe(returnTo);
  });

  it.each([
    { after: 24 * HOUR - 1000, status: 200 },
    { after: 24 * HOUR + 1, status: 400 },
  ])("works for 24 hours and not longer: a save after $after ms answers $status", async ({ after, status }) => {
    await signUp(FIRST);
    const { token } = await follow(linkIn(emails[0]));
    vi.setSystemTime(START + after);
    const saved = await save({ token });
    expect(saved.status).toBe(status);
    expect(saved.cookies.length > 0).toBe(status === 200);
    if (status === 400) expect((await follow(linkIn(emails[0]))).page.searchParams.get("error")).toBe("INVALID_TOKEN");
  });

  it("works once, and a saved password ends the account's other open links", async () => {
    await signUp(FIRST);
    await askLink();
    await askReset();
    const tokens = [];
    for (const email of emails) tokens.push((await follow(linkIn(email))).token);
    expect(new Set(tokens).size).toBe(3);

    expect((await save({ token: tokens[0]! })).status).toBe(200);
    for (const token of tokens) expect(await save({ token, password: SECOND })).toMatchObject({ status: 400, body: { code: "INVALID_TOKEN" }, cookies: [] });
    for (const email of emails) expect((await follow(linkIn(email))).page.searchParams.get("error")).toBe("INVALID_TOKEN");
    expect((await signIn(SECOND)).status).toBe(401);
    expect((await signIn(CHOSEN)).status).toBe(200);
  });

  it("keeps its account through the daily cleanup while it works", async () => {
    await signUp(FIRST);
    vi.setSystemTime(START + 23 * HOUR);
    await askLink();
    expect(await deleteOldUnverifiedAccounts({ db, now: START + 46 * HOUR })).toEqual({ deleted: 0, skipped: 0 });
    expect(await deleteOldUnverifiedAccounts({ db, now: START + 47 * HOUR })).toEqual({ deleted: 1, skipped: 0 });
  });

  it("gives a suspended account no session", async () => {
    await signUp(FIRST);
    await db.update(user).set({ suspendedAt: new Date(), suspendedReason: "Spam", suspendedBy: "admin" });
    expect(await choose({ email: emails[0] })).toMatchObject({ status: 403, body: { code: ACCOUNT_SUSPENDED }, cookies: [] });
    expect(await db.$count(session)).toBe(0);
  });

  it("is never sent for an admin's account", async () => {
    await signUp(FIRST);
    await db.update(user).set({ isAdmin: true });
    useRealOutbox();
    expect((await askLink()).status).toBe(200);
    expect((await signUp(SECOND)).status).toBe(200);
    expect(await queuedEmails()).toEqual([]);
    expect(await db.$count(verification)).toBe(1);
  });

  it("verifies nothing when its account is deleted during the save", async () => {
    await signUp(FIRST);
    const { internalAdapter } = await auth.$context;
    const update = internalAdapter.updatePassword;
    vi.spyOn(internalAdapter, "updatePassword").mockImplementationOnce(async (...args) => {
      await update(...args);
      await db.delete(user);
    });
    expect(await choose({ email: emails[0] })).toMatchObject({ status: 400, body: { code: "INVALID_TOKEN" }, cookies: [] });
    expect(await db.$count(session)).toBe(0);
  });

  it("can't be Better Auth's own: that endpoint is off", async () => {
    await signUp(FIRST);
    const { secret } = await auth.$context;
    const token = await createEmailVerificationToken(secret, EMAIL, undefined, 3600, { userId: (await currentUser())!.id });
    for (const path of ["/verify-email", "/verify-email/", "//verify-email"]) {
      const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth${path}?token=${token}&callbackURL=%2F`));
      expect(response.status, path).toBe(404);
    }
    expect(await currentUser()).toMatchObject({ emailVerified: false });
    expect(await db.$count(session)).toBe(0);
  });
});

describe("other ways to an address", () => {
  it("a finished password reset verifies the address too, but signs nobody in", async () => {
    await signUp(FIRST);
    await askReset();
    expect(await choose({ email: emails[1] })).toMatchObject({ status: 200, cookies: [] });
    expect(await currentUser()).toMatchObject({ emailVerified: true });
    expect((await signIn(CHOSEN)).status).toBe(200);
    expect((await signIn(FIRST)).status).toBe(401);
  });

  it("a password reset link still works for one hour only", async () => {
    await signUpVerified({ auth, db, email: EMAIL, password: FIRST });
    emails.length = 0;
    await askReset();
    const { token } = await follow(linkIn(emails[0]));
    vi.setSystemTime(START + HOUR + 1);
    expect((await save({ token })).status).toBe(400);
    expect((await signIn(FIRST)).status).toBe(200);
  });

  it("a session of an unverified account is refused, on /rpc and on Better Auth's own endpoints, and its row goes", async () => {
    const { userId, headers } = await signUpVerified({ auth, db, email: EMAIL, password: FIRST });
    expect(await actorOf(headers)).toMatchObject({ kind: "user", userId });
    await db.update(user).set({ emailVerified: false });
    const response = await auth.handler(new Request(`${TEST_AUTH_BASE_URL}/api/auth/list-sessions`, { headers }));
    expect(response.status).toBe(401);
    expect(await db.$count(session)).toBe(0);
    expect(await actorOf(headers)).toEqual({ kind: "visitor" });
  });
});

describe("answers that tell nobody which address has an account", () => {
  it("a sign-up answers the same for a new, an unverified and a verified address, and tells a verified one's owner", async () => {
    const fresh = await signUp(FIRST);
    expect(comparable(await signUp(SECOND))).toEqual(comparable(fresh));
    await choose({ email: emails[0] });
    const before = { user: await currentUser(), accounts: await db.select().from(account).all() };
    emails.length = 0;

    expect(comparable(await signUp(SECOND))).toEqual(comparable(fresh));
    expect({ user: await currentUser(), accounts: await db.select().from(account).all() }).toEqual(before);
    expect((await signIn(SECOND)).status).toBe(401);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: EMAIL, subject: "You already have an account" });
    for (const path of ["/sign-in", "/reset-password"]) expect(emails[0]!.text).toContain(`${TEST_AUTH_BASE_URL}${path}\n`);
  });

  it("asking for a new link does too, and emails only an account that waits", async () => {
    await signUp(FIRST);
    await signUpVerified({ auth, db, email: "verified@example.com", password: SECOND });
    emails.length = 0;
    const waiting = await askLink();
    expect(waiting.status).toBe(200);
    for (const email of ["nobody@example.com", "verified@example.com"]) expect(await askLink(email)).toEqual(waiting);
    expect(emails.map((email) => email.to)).toEqual([EMAIL]);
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
    expect((await follow(linkIn(emails[0]))).page.searchParams.get("error")).toBe("INVALID_TOKEN");
  });

  it("keeps a verified one and links to it", async () => {
    const { userId } = await signUpVerified({ auth, db, email: EMAIL, password: FIRST });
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
    expect(emails.map((email) => email.subject)).toEqual(["Choose your password"]);
    expect((await follow(linkIn(emails[0]))).page.searchParams.get("returnTo")).toBe("/settings");
  });

  it("a password chosen with the link is then the only login", async () => {
    await googleSignIn({ emailVerified: false });
    expect((await choose({ email: emails[0] })).status).toBe(200);
    expect(await providers()).toEqual(["credential"]);
    expect((await googleSignIn({ emailVerified: false })).location).toBe("/sign-in?error=account_not_linked");
  });

  it("leaves a suspended one, which stays suspended", async () => {
    await signUp(FIRST);
    await db.update(user).set({ suspendedAt: new Date(), suspendedReason: "Spam", suspendedBy: "admin" });
    const before = await currentUser();
    expect((await googleSignIn()).location).toBe("/sign-in?error=account_not_linked");
    expect(await currentUser()).toEqual(before);
  });
});

// Account deletion with the real Better Auth config on SQLite: the actor's sign-in time comes from the session row, and
// deleting the account ends every session at once.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actorFromHeaders } from "#server/auth/actor";
import { createAuth } from "#server/auth/auth";
import type { Auth } from "#server/auth/auth";
import { session } from "#server/db/schema/auth";
import { deleteAccount } from "#server/features/accounts/accounts.service";
import { errorOf } from "#server/features/courses/tests/fixtures";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";

const BASE_URL = "http://localhost:3000";
const START = Date.parse("2026-12-01T00:00:00Z");
const HOUR = 60 * 60 * 1000;
const PASSWORD = "correct horse battery";

let db: Db;
let auth: Auth;

function cookieHeaders(response: Headers) {
  return new Headers({ cookie: response.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ") });
}

async function signUp(email: string) {
  const { headers } = await auth.api.signUpEmail({ body: { email, password: PASSWORD, name: "Learner" }, returnHeaders: true });
  return cookieHeaders(headers);
}

async function signIn(email: string) {
  const { headers } = await auth.api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  return cookieHeaders(headers);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  ({ db } = await createAuthorTestDb());
  auth = createAuth({
    db,
    secret: "test-secret-test-secret-test-secret-123",
    baseURL: BASE_URL,
    turnstileSecretKey: "turnstile-test-secret",
    turnstileVerifyUrl: "https://turnstile.test/siteverify",
    dev: true,
    accountSignInLimit: async () => "allow",
    queueEmail: async () => {},
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("account deletion with Better Auth", () => {
  it("the actor carries the session's sign-in time", async () => {
    const cookies = await signUp("time@example.com");
    vi.setSystemTime(START + 3 * HOUR);
    const actor = await actorFromHeaders({ auth, headers: cookies, now: Date.now() });
    expect(actor).toMatchObject({ kind: "user", signedInAt: START });
  });

  it("ends every session of the account, and a fresh sign-in is needed after 24 hours", async () => {
    const first = await signUp("leaver@example.com");
    vi.setSystemTime(START + 25 * HOUR);
    const stale = await actorFromHeaders({ auth, headers: first, now: Date.now() });
    expect(await errorOf(deleteAccount({ db, actor: stale, requestId: null, now: Date.now(), afterCommit: () => {} }))).toMatchObject({ code: "REAUTH_REQUIRED" });

    const second = await signIn("leaver@example.com");
    const fresh = await actorFromHeaders({ auth, headers: second, now: Date.now() });
    expect(await deleteAccount({ db, actor: fresh, requestId: null, now: Date.now(), afterCommit: () => {} })).toEqual({ deleted: true });

    expect(await db.select().from(session).all()).toEqual([]);
    expect(await actorFromHeaders({ auth, headers: first, now: Date.now() })).toEqual({ kind: "visitor" });
    expect(await actorFromHeaders({ auth, headers: second, now: Date.now() })).toEqual({ kind: "visitor" });
  });
});

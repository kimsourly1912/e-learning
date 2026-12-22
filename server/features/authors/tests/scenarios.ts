// The application tests, written once and run on SQLite (authors.service.test.ts) and on local D1 (authors.d1.test.ts):
// one-batch decisions, their guards and the one-pending index must hold on both drivers. All go through the real router,
// so the policy, the input check and the output shape are tested too.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { authorFlags } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { auditEvents } from "#server/db/schema/audit";
import { user } from "#server/db/schema/auth";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
import { outboxMessages } from "#server/db/schema/outbox";
import { REAPPLY_WAIT_MS } from "#server/features/authors/authors.rules";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { callRpc, testContext } from "#server/testing/rpc";
import type { TestContextOptions } from "#server/testing/rpc";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

const handler = createRpcHandler({ router, policies: POLICIES });
const FORM = { publicName: "Dara Sok", teaches: "SQL for beginners", sampleUrl: "https://example.com/video", turnstileToken: "good" };
const REASON = "Please send <b>one</b> sample lesson first.";

type Row = typeof authorApplications.$inferSelect;

export function defineAuthorTests(getDb: () => Db) {
  let counter = 0;

  /** A new account, and its actor as the session would give it. */
  async function account(options: { emailVerified?: boolean; isAdmin?: boolean; authorStatus?: "none" | "active" | "revoked" } = {}) {
    const { emailVerified = true, isAdmin = false, authorStatus = "none" } = options;
    counter += 1;
    const db = getDb();
    const userId = `person-${counter}-${crypto.randomUUID().slice(0, 8)}`;
    await insertTestUser({ db, id: userId, emailVerified });
    await db.update(user).set({ isAdmin, authorStatus }).where(eq(user.id, userId));
    const actor: Actor = { kind: "user", userId, emailVerified, ...authorFlags({ isAdmin, authorStatus }) };
    return { userId, email: `${userId}@example.com`, actor };
  }

  interface CallOptions {
    path: string;
    actor: Actor;
    input?: unknown;
    context?: Partial<TestContextOptions>;
  }

  function call(options: CallOptions) {
    const { path, actor, input, context = {} } = options;
    return callRpc({ handler, context: testContext({ db: getDb(), actor, authorApplicationsOpen: true, ...context }), path, input });
  }

  interface SubmitOptions {
    actor: Actor;
    input?: object;
    context?: Partial<TestContextOptions>;
  }

  function submit(options: SubmitOptions) {
    const { actor, input = {}, context = {} } = options;
    return call({ path: "authorApplication/submit", actor, input: { ...FORM, ...input }, context });
  }

  const rowsOf = (userId: string): Promise<Row[]> => getDb().select().from(authorApplications).where(eq(authorApplications.userId, userId)).orderBy(authorApplications.createdAt).all();
  const statusOf = async (userId: string) => (await getDb().select({ status: user.authorStatus }).from(user).where(eq(user.id, userId)).get())?.status;
  const profileOf = (userId: string) => getDb().select().from(authorProfiles).where(eq(authorProfiles.userId, userId)).get();
  const auditOf = (targetId: string) => getDb().select().from(auditEvents).where(eq(auditEvents.targetId, targetId)).all();

  async function emailsTo(address: string) {
    const rows = await getDb().select().from(outboxMessages).where(eq(outboxMessages.kind, "email")).all();
    return rows.map((row) => JSON.parse(row.payloadJson) as { to: string; subject: string; text: string; html: string }).filter((email) => email.to === address);
  }

  async function pendingRequest() {
    const applicant = await account();
    expect((await submit({ actor: applicant.actor })).status).toBe(200);
    const [row] = await rowsOf(applicant.userId);
    return { applicant, id: row!.id };
  }

  interface FootprintOptions {
    userId: string;
    id: string;
  }

  /** Everything a decision could change, to prove that a refused one changed nothing. */
  async function footprint(options: FootprintOptions) {
    const { userId, id } = options;
    return { rows: await rowsOf(userId), status: await statusOf(userId), profile: await profileOf(userId), audit: (await auditOf(id)).length, emails: await getDb().$count(outboxMessages) };
  }

  describe("authorApplication.submit", () => {
    it("saves the request and, in the same batch, an audit row without the typed text and the emails", async () => {
      const admin = await account({ isAdmin: true });
      const unverifiedAdmin = await account({ isAdmin: true, emailVerified: false });
      const applicant = await account();
      const result = await submit({ actor: applicant.actor, input: { publicName: "  Dara   Sok " } });
      expect(result.status).toBe(200);
      const [row] = await rowsOf(applicant.userId);
      expect(row).toMatchObject({ status: "pending", publicName: "Dara Sok", teaches: FORM.teaches, sampleUrl: FORM.sampleUrl, version: 1, decidedAt: null });
      expect(result.body).toEqual({
        applicationsOpen: true, canApply: false, reapplyAt: null,
        application: { id: row!.id, status: "pending", publicName: "Dara Sok", teaches: FORM.teaches, sampleUrl: FORM.sampleUrl, createdAt: row!.createdAt, decidedAt: null, decisionReason: null, version: 1 },
      });
      const [audit] = await auditOf(row!.id);
      expect(audit).toMatchObject({ action: "author.application.submit", actorId: applicant.userId, targetType: "author_application", metadataJson: "{}" });

      expect(await emailsTo(applicant.email)).toMatchObject([{ subject: "We got your request to become an author" }]);
      const toAdmin = await emailsTo(admin.email);
      expect(toAdmin).toMatchObject([{ subject: "New author request" }]);
      // An admin's inbox row outlives the applicant's account, so it holds nothing about them.
      expect(JSON.stringify(toAdmin)).not.toMatch(new RegExp(`Dara|${applicant.userId}|SQL`));
      expect(await emailsTo(unverifiedAdmin.email)).toEqual([]);
    });

    it("is refused unless applications are open, whatever the page shows", async () => {
      const applicant = await account();
      expect(await submit({ actor: applicant.actor, input: {}, context: { authorApplicationsOpen: false } })).toMatchObject({ status: 403, body: { code: "APPLICATIONS_CLOSED" } });
      expect(await rowsOf(applicant.userId)).toEqual([]);
      expect((await call({
        path: "authorApplication/mine",
        actor: applicant.actor,
        input: undefined,
        context: { authorApplicationsOpen: false },
      })).body).toMatchObject({ applicationsOpen: false, canApply: false });
      expect((await call({ path: "authorApplication/mine", actor: applicant.actor })).body).toMatchObject({ applicationsOpen: true, canApply: true, application: null });
    });

    it("needs a verified account that was never an author", async () => {
      expect(await submit({ actor: { kind: "visitor" } })).toMatchObject({ status: 401 });
      expect(await submit({ actor: (await account({ emailVerified: false })).actor })).toMatchObject({ status: 403, body: { code: "EMAIL_NOT_VERIFIED" } });
      for (const authorStatus of ["active", "revoked"] as const) {
        const person = await account({ authorStatus });
        expect(await submit({ actor: person.actor })).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
        expect((await call({ path: "authorApplication/mine", actor: person.actor })).body).toMatchObject({ canApply: false });
      }
    });

    it("the batch refuses an account made an author after its session was read", async () => {
      const applicant = await account();
      await getDb().update(user).set({ authorStatus: "active" }).where(eq(user.id, applicant.userId));
      expect(await submit({ actor: applicant.actor })).toMatchObject({ status: 409, body: { code: "ALREADY_AUTHOR" } });
      expect(await rowsOf(applicant.userId)).toEqual([]);
    });

    it("refuses a banned name, a bad token and a failed check, and saves nothing", async () => {
      const applicant = await account();
      expect(await submit({ actor: applicant.actor, input: { publicName: "Big Shit" } })).toMatchObject({ status: 400, body: { code: "PUBLIC_NAME_NOT_ALLOWED" } });
      expect(await submit({ actor: applicant.actor, input: { turnstileToken: "bad" } })).toMatchObject({ status: 400, body: { code: "TURNSTILE_FAILED" } });
      for (const input of [{ publicName: "x" }, { teaches: "" }, { sampleUrl: "http://example.com" }, { turnstileToken: "" }, { status: "approved" }, { userId: "someone" }]) {
        expect(await submit({ actor: applicant.actor, input })).toMatchObject({ status: 400, body: { code: "VALIDATION_FAILED" } });
      }
      expect(await rowsOf(applicant.userId)).toEqual([]);
    });

    it("refuses a second request while one waits, also when two are sent at once, without using up a token", async () => {
      const applicant = await account();
      const both = await Promise.all([submit({ actor: applicant.actor }), submit({ actor: applicant.actor })]);
      expect(both.map((result) => result.status).sort()).toEqual([200, 409]);
      let asked = 0;
      const verifyTurnstile = async () => { asked += 1; return true; };
      expect(await submit({ actor: applicant.actor, input: {}, context: { verifyTurnstile } })).toMatchObject({ status: 409, body: { code: "APPLICATION_PENDING" } });
      expect(asked).toBe(0);
      expect(await rowsOf(applicant.userId)).toHaveLength(1);
    });

    it("after a rejection waits 30 days from the decision, then opens again", async () => {
      const { applicant, id } = await pendingRequest();
      const admin = await account({ isAdmin: true });
      await call({
        path: "admin/application/reject",
        actor: admin.actor,
        input: { id, expectedVersion: 1, reason: REASON },
      });
      const [row] = await rowsOf(applicant.userId);
      const until = row!.decidedAt! + REAPPLY_WAIT_MS;
      expect(await submit({ actor: applicant.actor })).toMatchObject({ status: 409, body: { code: "APPLICATION_WAIT", data: { reapplyAt: until } } });
      expect((await call({ path: "authorApplication/mine", actor: applicant.actor })).body).toMatchObject({ canApply: false, reapplyAt: until, application: { status: "rejected", decisionReason: REASON } });
      expect((await call({ path: "me/summary", actor: applicant.actor, input: { courseIds: [] } })).body).toMatchObject({ applicationStatus: "rejected", reapplyAt: until, applicationsOpen: true, isAdmin: false, isAuthor: false });

      // 30 days later. The request itself was sent long ago; only the decision counts.
      await getDb().update(authorApplications).set({ decidedAt: Date.now() - REAPPLY_WAIT_MS }).where(eq(authorApplications.id, id));
      expect((await call({ path: "authorApplication/mine", actor: applicant.actor })).body).toMatchObject({ canApply: true, reapplyAt: null });
      expect(await submit({ actor: applicant.actor })).toMatchObject({ status: 200, body: { application: { status: "pending" } } });
      expect((await call({ path: "me/summary", actor: applicant.actor, input: { courseIds: [] } })).body).toMatchObject({ applicationStatus: "pending", reapplyAt: null });
      // Switched off, or for an account that can't apply, the request isn't read at all (two queries on every page load).
      const closed = { authorApplicationsOpen: false };
      expect((await call({ path: "me/summary", actor: applicant.actor, input: { courseIds: [] }, context: closed })).body).toMatchObject({ applicationStatus: "none", reapplyAt: null, applicationsOpen: false });
      const asAuthor: Actor = { ...(applicant.actor as Extract<Actor, { kind: "user" }>), canApplyAsAuthor: false };
      expect((await call({ path: "me/summary", actor: asAuthor, input: { courseIds: [] } })).body).toMatchObject({ applicationStatus: "none" });
    });
  });

  describe("authorApplication.withdraw", () => {
    it("takes back the caller's waiting request, and they may apply again at once", async () => {
      const { applicant, id } = await pendingRequest();
      expect(await call({
        path: "authorApplication/withdraw",
        actor: applicant.actor,
        input: { id, expectedVersion: 1 },
        context: { authorApplicationsOpen: false },
      })).toMatchObject({ status: 200, body: { application: { status: "withdrawn", version: 2 } } });
      expect((await call({ path: "me/summary", actor: applicant.actor, input: { courseIds: [] } })).body).toMatchObject({ applicationStatus: "none" });
      expect((await submit({ actor: applicant.actor })).status).toBe(200);
      expect((await rowsOf(applicant.userId)).map((row) => row.status).sort()).toEqual(["pending", "withdrawn"]);
    });

    it("answers 404 for someone else's, 409 for a stale version or a closed one", async () => {
      const { applicant, id } = await pendingRequest();
      const other = await account();
      const withdraw = (actor: Actor, expectedVersion = 1) => call({
        path: "authorApplication/withdraw",
        actor,
        input: { id, expectedVersion },
      });
      expect(await withdraw(other.actor)).toMatchObject({ status: 404, body: { code: "APPLICATION_NOT_FOUND" } });
      expect(await withdraw(applicant.actor, 2)).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT", data: { currentVersion: 1 } } });
      expect(await rowsOf(applicant.userId)).toMatchObject([{ status: "pending", version: 1 }]);
      await withdraw(applicant.actor);
      expect(await withdraw(applicant.actor)).toMatchObject({ status: 409, body: { code: "APPLICATION_DECIDED" } });
    });
  });

  describe("admin.application", () => {
    it("lists waiting requests first, oldest first, then the rest, with no user id or email", async () => {
      const db = getDb();
      const admin = await account({ isAdmin: true });
      const people = await Promise.all([account(), account(), account(), account()]);
      const [older, newer, rejected, withdrawn] = people.map((person) => person.userId);
      const base = { teaches: "x", publicName: "List Test" };
      // Long ago, so the waiting ones lead the shared D1 database's list.
      await db.insert(authorApplications).values([
        { ...base, id: `list-new-${counter}`, userId: newer!, createdAt: 2, updatedAt: 2 },
        { ...base, id: `list-old-${counter}`, userId: older!, createdAt: 1, updatedAt: 1 },
        { ...base, id: `list-withdrawn-${counter}`, userId: withdrawn!, status: "withdrawn", createdAt: 0, updatedAt: 9e12 },
        { ...base, id: `list-rejected-${counter}`, userId: rejected!, status: "rejected", decidedAt: 5, decidedBy: admin.userId, decisionReason: "no", createdAt: 0, updatedAt: 9e12 + 1 },
      ]);
      const { body, status } = await call({ path: "admin/application/list", actor: admin.actor, input: {} });
      expect(status).toBe(200);
      const list = body as unknown as { applications: { id: string; status: string }[]; page: number; pageCount: number; pendingCount: number };
      const ids = list.applications.map((item) => item.id);
      expect(ids.slice(0, 2)).toEqual([`list-old-${counter}`, `list-new-${counter}`]);
      const firstClosed = list.applications.findIndex((item) => item.status !== "pending");
      expect(firstClosed).toBe(list.pendingCount);
      expect(ids.slice(firstClosed, firstClosed + 2)).toEqual([`list-rejected-${counter}`, `list-withdrawn-${counter}`]);
      expect(JSON.stringify(body)).not.toMatch(/person-|@/);
      expect((await call({ path: "admin/application/list", actor: admin.actor, input: { page: 9999 } })).body).toMatchObject({ applications: [], page: 9999 });
      await Promise.all(people.map((person) => db.delete(authorApplications).where(eq(authorApplications.userId, person.userId))));
    });

    it("shows 25 a page", async () => {
      const db = getDb();
      const admin = await account({ isAdmin: true });
      const person = await account();
      const before = await db.$count(authorApplications);
      for (let n = 0; n < 26; n += 1) {
        await db.insert(authorApplications).values({ id: `page-${counter}-${n}`, userId: person.userId, status: "withdrawn", publicName: "Page", teaches: "x", createdAt: n, updatedAt: n });
      }
      const first = (await call({ path: "admin/application/list", actor: admin.actor, input: {} })).body as unknown as { applications: unknown[]; pageCount: number };
      expect(first.applications).toHaveLength(25);
      expect(first.pageCount).toBe(Math.ceil((before + 26) / 25));
      await db.delete(authorApplications).where(eq(authorApplications.userId, person.userId));
    });

    it("shows one request with the account's facts, and 404 for an unknown id", async () => {
      const admin = await account({ isAdmin: true });
      const { id } = await pendingRequest();
      const { body } = await call({ path: "admin/application/get", actor: admin.actor, input: { id } });
      expect(body).toMatchObject({ id, teaches: FORM.teaches, sampleUrl: FORM.sampleUrl, version: 1, account: { createdAt: expect.any(Number), emailVerified: true, coursesFinished: 0 } });
      expect(JSON.stringify(body)).not.toMatch(/person-|@/);
      expect(await call({ path: "admin/application/get", actor: admin.actor, input: { id: crypto.randomUUID() } })).toMatchObject({ status: 404, body: { code: "APPLICATION_NOT_FOUND" } });
    });

    it("approve: the status, the profile, the request, the audit row and the email land together", async () => {
      const admin = await account({ isAdmin: true });
      const { applicant, id } = await pendingRequest();
      const result = await call({
        path: "admin/application/approve",
        actor: admin.actor,
        input: { id, expectedVersion: 1 },
      });
      expect(result).toMatchObject({ status: 200, body: { status: "approved", version: 2 } });
      expect(await statusOf(applicant.userId)).toBe("active");
      expect(await profileOf(applicant.userId)).toMatchObject({ publicName: "Dara Sok", bio: "", version: 1 });
      expect(await rowsOf(applicant.userId)).toMatchObject([{ status: "approved", decidedBy: admin.userId, decidedAt: expect.any(Number), decisionReason: null }]);
      const audit = (await auditOf(id)).find((row) => row.action === "admin.application.approve");
      expect(audit).toMatchObject({ actorId: admin.userId, metadataJson: JSON.stringify({ applicantId: applicant.userId }) });
      expect((await emailsTo(applicant.email)).map((email) => email.subject)).toContain("You are now an author");
    });

    it("reject: keeps the reason on the request and in the applicant's email, never in the audit row", async () => {
      const admin = await account({ isAdmin: true });
      const { applicant, id } = await pendingRequest();
      expect(await call({
        path: "admin/application/reject",
        actor: admin.actor,
        input: { id, expectedVersion: 1, reason: " " },
      })).toMatchObject({ status: 400 });
      expect(await call({ path: "admin/application/reject", actor: admin.actor, input: { id, expectedVersion: 1 } })).toMatchObject({ status: 400 });
      expect(await call({
        path: "admin/application/reject",
        actor: admin.actor,
        input: { id, expectedVersion: 1, reason: REASON },
      })).toMatchObject({ status: 200, body: { status: "rejected", decisionReason: REASON } });
      expect(await statusOf(applicant.userId)).toBe("none");
      expect(await profileOf(applicant.userId)).toBeUndefined();
      expect(JSON.stringify(await auditOf(id))).not.toContain("sample lesson");
      const email = (await emailsTo(applicant.email)).find((item) => item.text.includes("sample lesson"))!;
      expect(email.html).toContain("&#60;b&#62;one");
      expect(email.html).not.toContain("<b>");
    });

    it.each(["approve", "reject"])("%s: 409 for a stale version or a closed request, 404 for an unknown one, and nothing changes", async (action) => {
      const admin = await account({ isAdmin: true });
      const { applicant, id } = await pendingRequest();
      const extra = action === "reject" ? { reason: REASON } : {};
      const before = await footprint({ userId: applicant.userId, id });
      expect(await call({
        path: `admin/application/${action}`,
        actor: admin.actor,
        input: { id, expectedVersion: 2, ...extra },
      })).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT", data: { currentVersion: 1 } } });
      expect(await footprint({ userId: applicant.userId, id })).toEqual(before);
      await call({ path: "authorApplication/withdraw", actor: applicant.actor, input: { id, expectedVersion: 1 } });
      const closed = await footprint({ userId: applicant.userId, id });
      for (const expectedVersion of [1, 2]) {
        expect(await call({
          path: `admin/application/${action}`,
          actor: admin.actor,
          input: { id, expectedVersion, ...extra },
        })).toMatchObject({ status: 409, body: { code: "APPLICATION_DECIDED" } });
      }
      expect(await footprint({ userId: applicant.userId, id })).toEqual(closed);
      expect(await call({
        path: `admin/application/${action}`,
        actor: admin.actor,
        input: { id: crypto.randomUUID(), expectedVersion: 1, ...extra },
      })).toMatchObject({ status: 404 });
    });

    it("two decisions at once: exactly one counts, and the account matches it", async () => {
      const admin = await account({ isAdmin: true });
      const { applicant, id } = await pendingRequest();
      const results = await Promise.all([
        call({ path: "admin/application/approve", actor: admin.actor, input: { id, expectedVersion: 1 } }),
        call({ path: "admin/application/reject", actor: admin.actor, input: { id, expectedVersion: 1, reason: REASON } }),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
      const [row] = await rowsOf(applicant.userId);
      expect(await statusOf(applicant.userId)).toBe(row!.status === "approved" ? "active" : "none");
      expect((await profileOf(applicant.userId)) !== undefined).toBe(row!.status === "approved");
      expect((await auditOf(id)).filter((event) => event.action.startsWith("admin."))).toHaveLength(1);
    });

    it("no learner, author or visitor reaches any admin call", async () => {
      const { id } = await pendingRequest();
      const calls: [string, object][] = [
        ["admin/application/list", {}], ["admin/application/get", { id }], ["admin/application/approve", { id, expectedVersion: 1 }],
        ["admin/application/reject", { id, expectedVersion: 1, reason: "x" }], ["admin/author/grant", { email: "a@example.com", publicName: "Dara" }],
      ];
      const learner = await account();
      const author = await account({ authorStatus: "active" });
      for (const [path, input] of calls) {
        expect((await call({ path, actor: { kind: "visitor" }, input })).status, path).toBe(401);
        for (const { actor } of [learner, author]) expect((await call({ path, actor, input })).status, path).toBe(403);
      }
    });
  });

  describe("admin.author.grant", () => {
    const grant = (actor: Actor, email: string, publicName = "Teacher Dara") => call({
      path: "admin/author/grant",
      actor,
      input: { email, publicName },
    });

    it("makes a verified account an author by email, any letter case, without a request", async () => {
      const admin = await account({ isAdmin: true });
      const person = await account();
      expect(await grant(admin.actor, person.email.toUpperCase())).toMatchObject({ status: 200, body: { publicName: "Teacher Dara", closedApplication: false } });
      expect(await statusOf(person.userId)).toBe("active");
      expect(await profileOf(person.userId)).toMatchObject({ publicName: "Teacher Dara" });
      const [audit] = await auditOf(person.userId);
      expect(audit).toMatchObject({ action: "admin.author.grant", actorId: admin.userId, targetType: "user" });
      expect(JSON.stringify(audit)).not.toMatch(/@|Teacher/);
      expect(await emailsTo(person.email)).toMatchObject([{ subject: "You are now an author" }]);
    });

    it("approves the waiting request in the same batch", async () => {
      const admin = await account({ isAdmin: true });
      const { applicant } = await pendingRequest();
      expect((await grant(admin.actor, applicant.email)).body).toEqual({ publicName: "Teacher Dara", closedApplication: true });
      expect(await rowsOf(applicant.userId)).toMatchObject([{ status: "approved", decidedBy: admin.userId, version: 2 }]);
      expect(await profileOf(applicant.userId)).toMatchObject({ publicName: "Teacher Dara" });
    });

    it("two grants at once: one counts, with one audit row and one email", async () => {
      const admin = await account({ isAdmin: true });
      const person = await account();
      const results = await Promise.all([grant(admin.actor, person.email, "First Name"), grant(admin.actor, person.email, "Second Name")]);
      expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
      const won = results.find((result) => result.status === 200)!.body as { publicName: string };
      expect(await profileOf(person.userId)).toMatchObject({ publicName: won.publicName, version: 1 });
      expect(await auditOf(person.userId)).toHaveLength(1);
      expect(await emailsTo(person.email)).toHaveLength(1);
    });

    it("refuses an unknown, unverified, active or revoked account and a banned name", async () => {
      const admin = await account({ isAdmin: true });
      expect(await grant(admin.actor, "nobody@example.com")).toMatchObject({ status: 404, body: { code: "USER_NOT_FOUND" } });
      const cases = [
        [await account({ emailVerified: false }), "USER_NOT_VERIFIED", "none"],
        [await account({ authorStatus: "active" }), "ALREADY_AUTHOR", "active"],
        [await account({ authorStatus: "revoked" }), "AUTHOR_REVOKED", "revoked"],
      ] as const;
      for (const [person, code, status] of cases) {
        expect(await grant(admin.actor, person.email)).toMatchObject({ status: 409, body: { code } });
        expect(await statusOf(person.userId)).toBe(status);
        expect(await profileOf(person.userId)).toBeUndefined();
      }
      const person = await account();
      expect(await grant(admin.actor, person.email, "Big Shit")).toMatchObject({ status: 400, body: { code: "PUBLIC_NAME_NOT_ALLOWED" } });
    });
  });

  describe("authorProfile", () => {
    it("shows and changes the caller's own name and bio; a stale save is 409", async () => {
      const author = await account({ authorStatus: "active" });
      await getDb().insert(authorProfiles).values({ userId: author.userId, publicName: "First Name", updatedAt: 1 });
      expect((await call({ path: "authorProfile/get", actor: author.actor })).body).toEqual({ publicName: "First Name", bio: "", version: 1 });
      const update = (expectedVersion: number, publicName: string, bio = "I teach SQL.") => call({
        path: "authorProfile/update",
        actor: author.actor,
        input: { expectedVersion, publicName, bio },
      });
      expect((await update(1, "New Name")).body).toEqual({ publicName: "New Name", bio: "I teach SQL.", version: 2 });
      expect(await update(1, "Old Tab")).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT", data: { currentVersion: 2 } } });
      expect(await update(2, "Big Shit")).toMatchObject({ status: 400, body: { code: "PUBLIC_NAME_NOT_ALLOWED" } });
      expect(await profileOf(author.userId)).toMatchObject({ publicName: "New Name", version: 2 });
      // One audit row, for the save that happened: no name or bio in it, none for the refused ones.
      const audit = (await auditOf(author.userId)).map(({ action, actorId, targetType, metadataJson }) => ({ action, actorId, targetType, metadataJson }));
      expect(audit).toEqual([{ action: "author.profile.update", actorId: author.userId, targetType: "user", metadataJson: "{}" }]);

      const both = await Promise.all([update(2, "Tab One"), update(2, "Tab Two")]);
      expect(both.map((result) => result.status).sort()).toEqual([200, 409]);
      expect(await profileOf(author.userId)).toMatchObject({ version: 3 });
    });
  });
}

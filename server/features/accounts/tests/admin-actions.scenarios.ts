// The admin's lists and actions on accounts and courses (M28, decision 0068), written once and run on SQLite
// (admin-actions.service.test.ts) and on local D1 (admin-actions.d1.test.ts): the guarded batches and the search's
// subqueries must hold on both drivers. All go through the real router, so policies, inputs and outputs are tested too.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ADMIN_COURSE_STATES, ADMIN_COURSES_PER_PAGE } from "#shared/contracts/admin";
import { revokeAuthorStatement, suspendUserStatement } from "#server/auth/account-rows";
import type { Actor } from "#server/auth/actor";
import { authorFlags } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { auditEvents } from "#server/db/schema/audit";
import { session, user } from "#server/db/schema/auth";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
import { courses, courseUpdates } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { nicknameReports } from "#server/db/schema/reports";
import { claimUpdateForPublishStatement } from "#server/features/courses/course-updates.repository";
import { publishCourseStatement } from "#server/features/courses/courses.repository";
import { ensureProfile } from "#server/features/profiles";
import { buildLearnerCourse } from "#server/features/progress/tests/fixtures";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestUser, TEST_AUTHOR_ID } from "#server/testing/users";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";

const handler = createRpcHandler({ router, policies: POLICIES });
const REASON = "Copied <b>lessons</b> from another site.";

interface AccountOptions {
  isAdmin?: boolean;
  authorStatus?: "none" | "active" | "revoked";
  publicName?: string;
}

/** The database must hold the author TEST_AUTHOR_ID, who owns every built course. */
export function defineAdminActionTests(getDb: () => Db) {
  let counter = 0;

  async function account(options: AccountOptions = {}) {
    const { isAdmin = false, authorStatus = "none", publicName } = options;
    const db = getDb();
    const userId = `person-${crypto.randomUUID()}`;
    await insertTestUser({ db, id: userId, emailVerified: true });
    await db.update(user).set({ isAdmin, authorStatus }).where(eq(user.id, userId));
    if (publicName) await db.insert(authorProfiles).values({ userId, publicName, updatedAt: 1 });
    const actor = { kind: "user", userId, emailVerified: true, signedInAt: Date.now(), ...authorFlags({ isAdmin, authorStatus }) } as Actor;
    return { userId, email: `${userId}@example.com`, actor };
  }

  interface CallOptions {
    path: string;
    actor: Actor;
    input?: unknown;
  }

  const call = (options: CallOptions) => callRpc({ handler, context: testContext({ db: getDb(), actor: options.actor }), path: options.path, input: options.input });
  const userRow = async (userId: string) => (await getDb().select().from(user).where(eq(user.id, userId)).get())!;
  const courseRow = async (id: string) => (await getDb().select().from(courses).where(eq(courses.id, id)).get())!;
  const auditOf = async (targetId: string) =>
    (await getDb().select().from(auditEvents).where(eq(auditEvents.targetId, targetId)).all()).filter((row) => row.action.startsWith("admin."));
  const outboxCount = () => getDb().$count(outboxMessages);

  async function emailsTo(address: string) {
    const rows = await getDb().select().from(outboxMessages).where(eq(outboxMessages.kind, "email")).all();
    return rows.map((row) => JSON.parse(row.payloadJson) as { to: string; subject: string; text: string; html: string }).filter((email) => email.to === address);
  }

  async function course() {
    counter += 1;
    const built = await buildLearnerCourse({ db: getDb(), key: `admin-actions-${counter}-${crypto.randomUUID().slice(0, 8)}` });
    return { ...built, version: (await courseRow(built.courseId)).version };
  }

  const insertSession = (userId: string) =>
    getDb().insert(session).values({ id: crypto.randomUUID(), userId, token: crypto.randomUUID(), expiresAt: new Date(Date.now() + 1e8), absoluteExpiresAt: new Date(Date.now() + 1e8), createdAt: new Date(), updatedAt: new Date() });

  describe("admin.user.* and admin.author.*", () => {
    it("suspending sets the row, ends every session of that user only, and leaves an audit row without the reason and an email with it", async () => {
      const [admin, target, other] = [await account({ isAdmin: true }), await account(), await account()];
      for (const userId of [target.userId, target.userId, other.userId]) await insertSession(userId);
      const result = await call({ path: "admin/user/suspend", actor: admin.actor, input: { userId: target.userId, reason: `  ${REASON} ` } });
      expect(result).toMatchObject({ status: 200, body: { id: target.userId, suspendedReason: REASON, suspendedAt: expect.any(Number) } });
      expect(await userRow(target.userId)).toMatchObject({ suspendedReason: REASON, suspendedBy: admin.userId });
      expect(await getDb().$count(session, eq(session.userId, target.userId))).toBe(0);
      expect(await getDb().$count(session, eq(session.userId, other.userId))).toBe(1);
      expect(await auditOf(target.userId)).toMatchObject([{ action: "admin.user.suspend", actorId: admin.userId, targetType: "user", metadataJson: "{}" }]);
      const [email] = await emailsTo(target.email);
      expect(email).toMatchObject({ subject: "Your account is suspended", text: expect.stringContaining(REASON) });
      expect(email!.html).not.toContain("<b>");
    });

    it("lifting clears the row and mails the reason; a second one and a second suspension are 409 and change nothing", async () => {
      const [admin, target] = [await account({ isAdmin: true }), await account()];
      const input = { userId: target.userId, reason: REASON };
      expect(await call({ path: "admin/user/unsuspend", actor: admin.actor, input })).toMatchObject({ status: 409, body: { code: "INVALID_STATE" } });
      expect((await call({ path: "admin/user/suspend", actor: admin.actor, input })).status).toBe(200);
      const emails = await outboxCount();
      expect(await call({ path: "admin/user/suspend", actor: admin.actor, input })).toMatchObject({ status: 409, body: { code: "INVALID_STATE" } });
      expect(await outboxCount()).toBe(emails);
      expect(await call({ path: "admin/user/unsuspend", actor: admin.actor, input: { ...input, reason: "A mistake." } })).toMatchObject({ status: 200, body: { suspendedAt: null, suspendedReason: null } });
      expect(await userRow(target.userId)).toMatchObject({ suspendedAt: null, suspendedReason: null, suspendedBy: null });
      expect((await emailsTo(target.email)).at(-1)).toMatchObject({ subject: "Your account is open again", text: expect.stringContaining("A mistake.") });
      expect((await auditOf(target.userId)).map((row) => row.action).sort()).toEqual(["admin.user.suspend", "admin.user.unsuspend"]);
    });

    it("revoking and restoring an author change the status both ways, each with its email and audit row, and keep the public name", async () => {
      const [admin, target] = [await account({ isAdmin: true }), await account({ authorStatus: "active", publicName: "Dara Sok" })];
      const input = { userId: target.userId, reason: REASON };
      expect(await call({ path: "admin/author/restore", actor: admin.actor, input })).toMatchObject({ status: 409, body: { code: "INVALID_STATE" } });
      expect(await call({ path: "admin/author/revoke", actor: admin.actor, input })).toMatchObject({
        status: 200, body: { authorStatus: "revoked", authorRevokedReason: REASON, publicName: "Dara Sok" },
      });
      expect(await call({ path: "admin/author/revoke", actor: admin.actor, input })).toMatchObject({ status: 409, body: { code: "INVALID_STATE" } });
      expect(await call({ path: "admin/author/restore", actor: admin.actor, input })).toMatchObject({ status: 200, body: { authorStatus: "active", authorRevokedReason: null } });
      expect((await emailsTo(target.email)).map((email) => email.subject).sort()).toEqual(["You are an author again", "You are no longer an author"]);
      for (const email of await emailsTo(target.email)) expect(email.text).toContain(REASON);
      const audit = await auditOf(target.userId);
      expect(audit.map((row) => row.action).sort()).toEqual(["admin.author.restore", "admin.author.revoke"]);
      expect(JSON.stringify(audit)).not.toContain("Copied");
    });

    it("never touches an admin account, one's own included, and changes nothing", async () => {
      const [admin, second] = [await account({ isAdmin: true, authorStatus: "active" }), await account({ isAdmin: true, authorStatus: "active" })];
      const emails = await outboxCount();
      for (const { userId } of [admin, second]) {
        for (const path of ["admin/user/suspend", "admin/author/revoke"]) {
          expect(await call({ path, actor: admin.actor, input: { userId, reason: REASON } }), path).toMatchObject({ status: 403, body: { code: "ADMIN_ACCOUNT" } });
        }
        // The statements refuse one too, should an account become an admin between the read and the batch.
        const db = getDb();
        for (const statement of [suspendUserStatement({ db, userId, reason: REASON, suspendedBy: "a", now: 1 }), revokeAuthorStatement({ db, userId, reason: REASON })]) {
          await expect(runBatch({ db, steps: [{ statement, expectRows: 1 }] })).rejects.toSatisfy(isBatchGuardError);
        }
        expect(await userRow(userId)).toMatchObject({ suspendedAt: null, authorStatus: "active" });
      }
      expect(await outboxCount()).toBe(emails);
    });

    it("two admins at once: one does it, the other gets 409, and there is one email", async () => {
      const [first, second, target] = [await account({ isAdmin: true }), await account({ isAdmin: true }), await account({ authorStatus: "active" })];
      const input = { userId: target.userId, reason: REASON };
      const results = await Promise.all([first, second].map(({ actor }) => call({ path: "admin/author/revoke", actor, input })));
      expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
      expect(await emailsTo(target.email)).toHaveLength(1);
    });

    it("needs an existing account, a reason of 1 to 500 characters, an admin, and a sign-in within 24 hours", async () => {
      const [admin, author, target] = [await account({ isAdmin: true }), await account({ authorStatus: "active" }), await account({ authorStatus: "active" })];
      const stale = { ...admin.actor, signedInAt: Date.now() - 25 * 60 * 60 * 1000 } as Actor;
      const input = { userId: target.userId, reason: REASON };
      for (const path of ["admin/user/suspend", "admin/user/unsuspend", "admin/author/revoke", "admin/author/restore"]) {
        expect(await call({ path, actor: admin.actor, input: { ...input, userId: "nobody" } }), path).toMatchObject({ status: 404, body: { code: "USER_NOT_FOUND" } });
        expect(await call({ path, actor: stale, input }), path).toMatchObject({ status: 403, body: { code: "REAUTH_REQUIRED" } });
        expect(await call({ path, actor: author.actor, input }), path).toMatchObject({ status: 403, body: { code: "FORBIDDEN" } });
        for (const reason of [undefined, "   ", "x".repeat(501)]) expect((await call({ path, actor: admin.actor, input: { ...input, reason } })).status, path).toBe(400);
      }
      expect(await userRow(target.userId)).toMatchObject({ suspendedAt: null, authorStatus: "active" });
    });
  });

  describe("admin.user.list and get", () => {
    it("finds people by email, nickname or public name in any letter case, and filters", async () => {
      const db = getDb();
      const tag = crypto.randomUUID().slice(0, 8);
      const [admin, author, learner] = [await account({ isAdmin: true }), await account({ authorStatus: "revoked", publicName: `Dara ${tag}` }), await account()];
      await ensureProfile({ db, userId: learner.userId, now: Date.now() });
      const list = async (input: object) => (await call({ path: "admin/user/list", actor: admin.actor, input })).body as unknown as { users: { id: string; nickname: string | null }[]; total: number };
      const idsOf = async (input: object) => (await list(input)).users.map((row) => row.id);

      expect(await idsOf({ search: `dARA ${tag.toUpperCase()}` })).toEqual([author.userId]);
      const byEmail = await list({ search: learner.email.toUpperCase() });
      expect(byEmail.users.map((row) => row.id)).toEqual([learner.userId]);
      expect(await idsOf({ search: byEmail.users[0]!.nickname!.toUpperCase() })).toEqual([learner.userId]);
      // Not a pattern: % and _ match themselves only.
      expect(await list({ search: "%" })).toMatchObject({ users: [], total: 0 });
      expect(await idsOf({ search: `${tag}`, filter: "author" })).toEqual([author.userId]);
      expect(await idsOf({ search: `${tag}`, filter: "admin" })).toEqual([]);
      expect(await idsOf({ search: admin.email, filter: "admin" })).toEqual([admin.userId]);
      expect(await idsOf({ search: learner.email, filter: "suspended" })).toEqual([]);
      await call({ path: "admin/user/suspend", actor: admin.actor, input: { userId: learner.userId, reason: REASON } });
      expect(await idsOf({ search: learner.email, filter: "suspended" })).toEqual([learner.userId]);
    });

    it("shows an account with its reasons, requests and open reports, and never who reported", async () => {
      const db = getDb();
      const [admin, target, reporter] = [await account({ isAdmin: true }), await account(), await account()];
      const report = { reportedUserId: target.userId, reporterUserId: reporter.userId, createdAt: 5 };
      await db.insert(nicknameReports).values([
        { ...report, id: crypto.randomUUID(), nickname: "BadName" },
        { ...report, id: crypto.randomUUID(), nickname: "BadName", reporterUserId: admin.userId, createdAt: 9 },
        { ...report, id: crypto.randomUUID(), nickname: "OldName", status: "dismissed", resolvedAt: 6 },
      ]);
      await db.insert(authorApplications).values({ id: crypto.randomUUID(), userId: target.userId, publicName: "Dara", teaches: "SQL", status: "rejected", decidedAt: 3, decidedBy: admin.userId, decisionReason: "No sample", createdAt: 2, updatedAt: 3 });
      const { status, body } = await call({ path: "admin/user/get", actor: admin.actor, input: { userId: target.userId } });
      expect(status).toBe(200);
      expect(body).toMatchObject({
        email: target.email, courseCount: 0, isAdmin: false, authorStatus: "none", suspendedReason: null,
        applications: [{ status: "rejected", decisionReason: "No sample" }],
        openReports: [{ nickname: "BadName", reportCount: 2, firstReportedAt: 5, lastReportedAt: 9 }],
      });
      expect(JSON.stringify(body)).not.toContain(reporter.userId);
      expect(await call({ path: "admin/user/get", actor: admin.actor, input: { userId: "nobody" } })).toMatchObject({ status: 404 });
      expect(await call({ path: "admin/user/get", actor: target.actor, input: { userId: target.userId } })).toMatchObject({ status: 403 });
    });
  });

  describe("admin.course.*", () => {
    it("taking down sets the three columns, moves the version and tells the owner; restoring clears them", async () => {
      const admin = await account({ isAdmin: true });
      const { courseId: id, version } = await course();
      const mails = (await emailsTo(`${TEST_AUTHOR_ID}@example.com`)).length;
      const down = await call({ path: "admin/course/takeDown", actor: admin.actor, input: { id, expectedVersion: version, reason: REASON } });
      expect(down).toMatchObject({ status: 200, body: { id, state: "takenDown", learners: 0, takenDown: { reason: REASON }, version: version + 1 } });
      expect(await courseRow(id)).toMatchObject({ takedownReason: REASON, takenDownBy: admin.userId, status: "published" });
      for (const [path, expectedVersion, code] of [["takeDown", version + 1, "INVALID_STATE"], ["restore", version, "VERSION_CONFLICT"]] as const) {
        expect(await call({ path: `admin/course/${path}`, actor: admin.actor, input: { id, expectedVersion, reason: REASON } }), path).toMatchObject({ status: 409, body: { code } });
      }
      const back = await call({ path: "admin/course/restore", actor: admin.actor, input: { id, expectedVersion: version + 1, reason: "Fixed now." } });
      expect(back).toMatchObject({ status: 200, body: { state: "published", takenDown: null, version: version + 2 } });
      expect(await courseRow(id)).toMatchObject({ takenDownAt: null, takedownReason: null, takenDownBy: null });
      const sent = (await emailsTo(`${TEST_AUTHOR_ID}@example.com`)).slice(mails);
      expect(sent.map((email) => email.subject).sort()).toEqual(["Your course is back", "Your course was taken down"]);
      const audit = await auditOf(id);
      expect(audit.map((row) => [row.action, row.metadataJson]).sort()).toEqual([["admin.course.restore", "{}"], ["admin.course.takeDown", "{}"]]);
    });

    it("refuses a stale version, an unknown course and a draft, and an admin who signed in long ago", async () => {
      const admin = await account({ isAdmin: true });
      const { courseId: id, version } = await course();
      const draft = await buildLearnerCourse({ db: getDb(), key: `admin-draft-${crypto.randomUUID().slice(0, 8)}`, publish: false });
      const takeDown = (input: object, actor = admin.actor) => call({ path: "admin/course/takeDown", actor, input: { id, expectedVersion: version, reason: REASON, ...input } });
      expect(await takeDown({ expectedVersion: version + 5 })).toMatchObject({ status: 409, body: { code: "VERSION_CONFLICT", data: { currentVersion: version } } });
      expect(await takeDown({ id: crypto.randomUUID() })).toMatchObject({ status: 404, body: { code: "COURSE_NOT_FOUND" } });
      expect(await takeDown({ id: draft.courseId, expectedVersion: (await courseRow(draft.courseId)).version })).toMatchObject({ status: 404, body: { code: "COURSE_NOT_FOUND" } });
      expect(await takeDown({}, { ...admin.actor, signedInAt: 0 } as Actor)).toMatchObject({ status: 403, body: { code: "REAUTH_REQUIRED" } });
      expect(await courseRow(id)).toMatchObject({ takenDownAt: null, version });
    });

    it("the list searches titles, filters, and never shows a draft", async () => {
      const db = getDb();
      const admin = await account({ isAdmin: true });
      const tag = crypto.randomUUID().slice(0, 8);
      const [live, down, draft] = [await course(), await course(), await buildLearnerCourse({ db, key: `list-${tag}`, publish: false })];
      for (const { courseId } of [live, down, draft]) await db.update(courses).set({ title: `Course ${tag}` }).where(eq(courses.id, courseId));
      await call({ path: "admin/course/takeDown", actor: admin.actor, input: { id: down.courseId, expectedVersion: (await courseRow(down.courseId)).version, reason: REASON } });
      const idsOf = async (input: object) => {
        const { body } = await call({ path: "admin/course/list", actor: admin.actor, input: { search: `COURSE ${tag}`, ...input } });
        return (body as unknown as { courses: { id: string }[] }).courses.map((row) => row.id);
      };
      expect((await idsOf({})).sort()).toEqual([live.courseId, down.courseId].sort());
      expect(await idsOf({ state: "takenDown" })).toEqual([down.courseId]);
      expect(await idsOf({ state: "published" })).toEqual([live.courseId]);
      // A draft never comes out, whatever the filter.
      for (const state of [undefined, ...ADMIN_COURSE_STATES]) expect(await idsOf({ state }), String(state)).not.toContain(draft.courseId);
      expect(await idsOf({ ownerId: admin.userId })).toEqual([]);
      expect(await idsOf({ ownerId: TEST_AUTHOR_ID, page: 2 })).toEqual([]);
      expect(await idsOf({ courseId: down.courseId })).toEqual([down.courseId]);
      expect(await idsOf({ courseId: draft.courseId })).toEqual([]);
    });

    interface Listed {
      courses: { id: string; state: string; takenDown: unknown }[];
      pageCount: number;
      total: number;
    }

    it("gives each course one state, and keeps a takedown over a revoked author", async () => {
      const db = getDb();
      const admin = await account({ isAdmin: true });
      const tag = crypto.randomUUID().slice(0, 8);
      const [revoked, suspended] = [await account({ authorStatus: "active" }), await account({ authorStatus: "active" })];
      const built = [await course(), await course(), await course(), await course(), await course(), await course()];
      const [live, closed, down, downRevoked, gone, paused] = built.map((item) => item.courseId) as [string, string, string, string, string, string];
      for (const id of [live, closed, down, downRevoked, gone, paused]) await db.update(courses).set({ title: `State ${tag}` }).where(eq(courses.id, id));
      for (const id of [downRevoked, gone]) await db.update(courses).set({ ownerId: revoked.userId }).where(eq(courses.id, id));
      await db.update(courses).set({ ownerId: suspended.userId }).where(eq(courses.id, paused));
      await db.update(courses).set({ status: "unpublished" }).where(eq(courses.id, closed));
      for (const id of [down, downRevoked]) {
        await call({ path: "admin/course/takeDown", actor: admin.actor, input: { id, expectedVersion: (await courseRow(id)).version, reason: REASON } });
      }
      await call({ path: "admin/author/revoke", actor: admin.actor, input: { userId: revoked.userId, reason: REASON } });
      await call({ path: "admin/user/suspend", actor: admin.actor, input: { userId: suspended.userId, reason: REASON } });

      async function states(state?: string) {
        const { body } = await call({ path: "admin/course/list", actor: admin.actor, input: { search: `State ${tag}`, state } });
        const view = body as unknown as Listed;
        expect(view.total).toBe(view.courses.length);
        return Object.fromEntries(view.courses.map((row) => [row.id, row.state]));
      }
      expect(await states()).toEqual({ [live]: "published", [closed]: "unpublished", [down]: "takenDown", [downRevoked]: "takenDown", [gone]: "hidden", [paused]: "hidden" });
      expect(Object.keys(await states("published"))).toEqual([live]);
      expect(Object.keys(await states("unpublished"))).toEqual([closed]);
      expect(Object.keys(await states("takenDown")).sort()).toEqual([down, downRevoked].sort());
      expect(Object.keys(await states("hidden")).sort()).toEqual([gone, paused].sort());

      // The same rule as the Overview's "open to learners", over every course in the database.
      const published = (await call({ path: "admin/course/list", actor: admin.actor, input: { state: "published" } })).body as unknown as Listed;
      const stats = (await call({ path: "admin/stats/overview", actor: admin.actor })).body as unknown as { courses: { openToLearners: number } };
      expect(published.total).toBe(stats.courses.openToLearners);

      await call({ path: "admin/author/restore", actor: admin.actor, input: { userId: revoked.userId, reason: REASON } });
      expect(await states()).toMatchObject({ [gone]: "published", [downRevoked]: "takenDown" });
    });

    it("filters by state before it pages, so the total and the second page are right", async () => {
      const db = getDb();
      const admin = await account({ isAdmin: true });
      const owner = await account({ authorStatus: "revoked" });
      const { courseId } = await course();
      const { categoryId } = await courseRow(courseId);
      const now = Date.now();
      const many = Array.from({ length: ADMIN_COURSES_PER_PAGE + 1 }, (_, index) => ({ id: newId(), slug: `hidden-${newId()}`, title: `Hidden ${index}`, ownerId: owner.userId, status: "published" as const, categoryId, publishedAt: now, createdAt: now, updatedAt: now }));
      for (const row of many) await db.insert(courses).values(row);
      const page = async (number: number) => (await call({ path: "admin/course/list", actor: admin.actor, input: { state: "hidden", ownerId: owner.userId, page: number } })).body as unknown as Listed;
      expect(await page(1)).toMatchObject({ total: many.length, pageCount: 2 });
      expect((await page(2)).courses.map((row) => row.id)).toEqual([many[0]!.id]);
      for (const row of many) await db.delete(courses).where(eq(courses.id, row.id));
    });

    it("the author sees the reason and edits on, but can't publish until it is restored, by the service or by the SQL itself", async () => {
      const db = getDb();
      const [admin, author] = [await account({ isAdmin: true }), { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true } as Actor];
      const { courseId: id, version } = await course();
      const asAuthor = (path: string, input: object) => call({ path, actor: author, input });
      expect((await asAuthor("courseUpdate/start", { courseId: id, expectedVersion: version })).status).toBe(200);
      expect((await call({ path: "admin/course/takeDown", actor: admin.actor, input: { id, expectedVersion: version, reason: REASON } })).status).toBe(200);

      const seen = await asAuthor("course/get", { id });
      expect(seen.body).toMatchObject({ takenDown: { reason: REASON }, liveVersion: version + 1 });
      const update = (await db.select().from(courseUpdates).where(eq(courseUpdates.courseId, id)).get())!;
      expect(update.baseVersion).toBe(version + 1);
      expect(await asAuthor("courseUpdate/publish", { courseId: id, expectedVersion: update.version })).toMatchObject({ status: 409, body: { code: "COURSE_TAKEN_DOWN" } });
      const claim = () => runBatch({ db, steps: [{ statement: claimUpdateForPublishStatement({ db, courseId: id, expectedVersion: update.version }), expectRows: 1 }] });
      await expect(claim()).rejects.toSatisfy(isBatchGuardError);

      expect((await asAuthor("course/unpublish", { id, expectedVersion: version + 1 })).status).toBe(200);
      expect(await asAuthor("course/publish", { id, expectedVersion: version + 2 })).toMatchObject({ status: 409, body: { code: "COURSE_TAKEN_DOWN" } });
      const publish = () => runBatch({ db, steps: [{ statement: publishCourseStatement({ db, id, expectedVersion: version + 2, now: 1 }), expectRows: 1 }] });
      await expect(publish()).rejects.toSatisfy(isBatchGuardError);

      expect((await call({ path: "admin/course/restore", actor: admin.actor, input: { id, expectedVersion: version + 2, reason: "Fixed." } })).status).toBe(200);
      expect(await asAuthor("course/publish", { id, expectedVersion: version + 3 })).toMatchObject({ status: 200, body: { status: "published", takenDown: null } });
      expect(await asAuthor("courseUpdate/publish", { courseId: id, expectedVersion: update.version })).toMatchObject({ status: 200 });
    });
  });
}

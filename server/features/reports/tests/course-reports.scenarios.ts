// The course report tests (M28, decision 0078), written once and run on SQLite (reports.service.test.ts) and on local D1
// (reports.d1.test.ts): the one-open index, the first-report guard and the guarded dismiss must hold on both drivers. All go
// through the real router, so policies, inputs and outputs are tested too.
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { POLICIES } from "#server/auth/policies";
import { auditEvents } from "#server/db/schema/audit";
import { user } from "#server/db/schema/auth";
import { courses } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { courseReports } from "#server/db/schema/reports";
import { buildLearnerCourse, newLearner, unpublish } from "#server/features/progress/tests/fixtures";
import { createRpcHandler } from "#server/orpc/handler";
import { router } from "#server/orpc/router";
import { callRpc, testContext } from "#server/testing/rpc";
import { insertTestUser, TEST_AUTHOR_ID } from "#server/testing/users";
import type { Db } from "#server/utils/db";

const handler = createRpcHandler({ router, policies: POLICIES });

interface Group {
  courseId: string;
  reportCount: number;
  [key: string]: unknown;
}

/** The database must hold the author TEST_AUTHOR_ID, who owns every built course. */
export function defineCourseReportTests(getDb: () => Db) {
  let counter = 0;

  async function course(options: { publish?: boolean } = {}) {
    counter += 1;
    return buildLearnerCourse({ db: getDb(), key: `course-reports-${counter}-${crypto.randomUUID().slice(0, 8)}`, ...options });
  }

  const learner = (emailVerified = true) => newLearner({ db: getDb(), id: `reporter-${crypto.randomUUID()}`, emailVerified });

  async function admin() {
    const db = getDb();
    const userId = `admin-${crypto.randomUUID()}`;
    await insertTestUser({ db, id: userId, emailVerified: true });
    await db.update(user).set({ isAdmin: true }).where(eq(user.id, userId));
    return { userId, email: `${userId}@example.com`, actor: { kind: "user", userId, emailVerified: true, isAdmin: true, isAuthor: false, signedInAt: Date.now() } satisfies Actor };
  }

  interface CallOptions {
    path: string;
    actor: Actor;
    input?: unknown;
  }

  const call = ({ path, actor, input }: CallOptions) => callRpc({ handler, context: testContext({ db: getDb(), actor }), path, input });
  const report = (actor: Actor, courseId: string, input: object = { reason: "spam" }) => call({ path: "courseReport/create", actor, input: { courseId, ...input } });
  const rowsOf = (courseId: string) => getDb().select().from(courseReports).where(eq(courseReports.courseId, courseId)).all();
  const auditOf = async (courseId: string) =>
    (await getDb().select().from(auditEvents).where(eq(auditEvents.targetId, courseId)).all()).filter((row) => row.action.startsWith("admin."));

  async function emailsTo(address: string) {
    const rows = await getDb().select().from(outboxMessages).where(eq(outboxMessages.kind, "email")).all();
    return rows.map((row) => JSON.parse(row.payloadJson) as { to: string; subject: string; text: string; html: string }).filter((email) => email.to === address);
  }

  interface GroupOptions {
    actor: Actor;
    courseId: string;
    status?: string;
  }

  /** Every page, as the D1 tests share one database. */
  async function groupOf(options: GroupOptions) {
    const { actor, courseId, status } = options;
    for (let page = 1; ; page += 1) {
      const { body } = await call({ path: "admin/courseReport/list", actor, input: { page, status } });
      const view = body as unknown as { courses: Group[]; pageCount: number };
      const group = view.courses.find((item) => item.courseId === courseId);
      if (group || page >= view.pageCount) return group;
    }
  }

  it("a verified learner reports a course they may open; the reporter comes from the session", async () => {
    const [{ courseId }, reporter] = [await course(), await learner()];
    expect(await report(reporter, courseId, { reason: "copied", note: "  From another\r\nsite. " })).toMatchObject({ status: 200, body: { reported: true } });
    expect(await rowsOf(courseId)).toMatchObject([
      { reporterUserId: (reporter as { userId: string }).userId, reason: "copied", note: "From another\nsite.", status: "open", resolvedAt: null, resolvedBy: null },
    ]);
  });

  it("refuses visitors, unverified learners and bad input", async () => {
    const [{ courseId }, reporter] = [await course(), await learner()];
    expect((await report({ kind: "visitor" }, courseId)).status).toBe(401);
    expect(await report(await learner(false), courseId)).toMatchObject({ status: 403, body: { code: "EMAIL_NOT_VERIFIED" } });
    for (const input of [{ reason: "boring" }, {}, { reason: "other" }, { reason: "other", note: "  " }, { reason: "spam", note: "x".repeat(501) }, { reason: "spam", reporterUserId: "x" }]) {
      expect(await report(reporter, courseId, input), JSON.stringify(input)).toMatchObject({ status: 400, body: { code: "VALIDATION_FAILED" } });
    }
    expect(await rowsOf(courseId)).toEqual([]);
  });

  it("answers 404 for a course the learner can't open: missing, a draft, unpublished or taken down; 400 for one's own", async () => {
    const db = getDb();
    const reporter = await learner();
    const [draft, closed, down, live] = [await course({ publish: false }), await course(), await course(), await course()];
    // Started before it was unpublished: still open to them, so they may report it.
    const student = await learner();
    expect((await call({ path: "learn/openLesson", actor: student, input: { courseId: closed.courseId, lessonId: closed.videoId } })).status).toBe(200);
    await unpublish({ db, courseId: closed.courseId });
    await db.update(courses).set({ takenDownAt: 5, takedownReason: "Copied", takenDownBy: "admin" }).where(eq(courses.id, down.courseId));
    for (const id of [crypto.randomUUID(), draft.courseId, closed.courseId, down.courseId]) {
      expect(await report(reporter, id)).toMatchObject({ status: 404, body: { code: "COURSE_NOT_FOUND" } });
    }
    expect((await report(student, closed.courseId)).status).toBe(200);
    const owner: Actor = { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true };
    expect(await report(owner, live.courseId)).toMatchObject({ status: 400, body: { code: "REPORT_OWN_COURSE" } });
    expect(await rowsOf(live.courseId)).toEqual([]);
  });

  it("one open report per learner and course, also when two are sent at once; a closed one doesn't count", async () => {
    const [{ courseId }, reporter, boss] = [await course(), await learner(), await admin()];
    const both = await Promise.all([report(reporter, courseId), report(reporter, courseId, { reason: "copied" })]);
    expect(both.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(both.find((result) => result.status === 409)!.body).toMatchObject({ code: "REPORT_ALREADY_OPEN" });
    // The second learner's report takes the other path (no email), and the index holds there too.
    expect((await report(await learner(), courseId)).status).toBe(200);
    expect(await report(reporter, courseId)).toMatchObject({ status: 409, body: { code: "REPORT_ALREADY_OPEN" } });
    expect(await rowsOf(courseId)).toHaveLength(2);
    expect((await call({ path: "admin/courseReport/dismiss", actor: boss.actor, input: { courseId, reportCount: 2 } })).status).toBe(200);
    expect((await report(reporter, courseId)).status).toBe(200);
  });

  it("only the first open report emails the admins, and it names the course only", async () => {
    const boss = await admin();
    const { courseId } = await course();
    const title = "<b>Bold</b> course";
    await getDb().update(courses).set({ title }).where(eq(courses.id, courseId));
    const [one, two] = [await learner(), await learner()];
    const sent = await Promise.all([report(one, courseId, { reason: "other", note: "Secret words" }), report(two, courseId)]);
    expect(sent.map((result) => result.status)).toEqual([200, 200]);
    const [email, ...more] = await emailsTo(boss.email);
    expect(more).toEqual([]);
    expect(email).toMatchObject({ subject: "A course was reported", text: expect.stringContaining(title) });
    expect(email!.html).not.toContain("<b>Bold");
    expect(JSON.stringify(email)).not.toMatch(/reporter-|Secret words/);

    // Once they are closed, the next report is a first one again.
    await call({ path: "admin/courseReport/dismiss", actor: boss.actor, input: { courseId, reportCount: 2 } });
    await report(one, courseId);
    expect(await emailsTo(boss.email)).toHaveLength(2);
  });

  it("the admin's list groups a course's reports, the longest waiting first, and never shows who reported", async () => {
    const db = getDb();
    const boss = await admin();
    const [older, newer] = [await course(), await course()];
    const insert = (values: Partial<typeof courseReports.$inferInsert> & { courseId: string; createdAt: number }) =>
      db.insert(courseReports).values({ id: crypto.randomUUID(), reason: "spam", ...values });
    const reporter = (await learner()) as { userId: string };
    // Long ago, so they lead the shared D1 database's list.
    await insert({ courseId: newer.courseId, createdAt: 3, reporterUserId: reporter.userId });
    await insert({ courseId: older.courseId, createdAt: 2, reason: "copied", note: "First note", reporterUserId: reporter.userId });
    await insert({ courseId: older.courseId, createdAt: 4 });
    await insert({ courseId: older.courseId, createdAt: 5, note: "Second note" });
    await insert({ courseId: older.courseId, createdAt: 1, status: "dismissed", resolvedAt: 9, resolvedBy: "admin" });
    const { body } = await call({ path: "admin/courseReport/list", actor: boss.actor, input: {} });
    const view = body as unknown as { courses: Group[] };
    expect(view.courses.slice(0, 2).map((item) => item.courseId)).toEqual([older.courseId, newer.courseId]);
    expect(view.courses[0]).toMatchObject({
      ownerId: TEST_AUTHOR_ID, state: "published", courseVersion: expect.any(Number), reportCount: 3,
      reasons: [{ reason: "spam", count: 2 }, { reason: "copied", count: 1 }],
      notes: [{ reason: "spam", note: "Second note", createdAt: 5 }, { reason: "copied", note: "First note", createdAt: 2 }],
      firstReportedAt: 2, lastReportedAt: 5, lastResolvedAt: null,
    });
    expect(JSON.stringify(body)).not.toContain("reporter-");
    // The group's state is the course list's: a takedown, and a published course whose author can't be seen.
    await db.update(courses).set({ takenDownAt: 5, takedownReason: "Copied", takenDownBy: boss.userId }).where(eq(courses.id, older.courseId));
    expect(await groupOf({ actor: boss.actor, courseId: older.courseId })).toMatchObject({ state: "takenDown" });
    await db.update(user).set({ authorStatus: "revoked" }).where(eq(user.id, TEST_AUTHOR_ID));
    expect(await groupOf({ actor: boss.actor, courseId: newer.courseId })).toMatchObject({ state: "hidden" });
    await db.update(user).set({ authorStatus: "active" }).where(eq(user.id, TEST_AUTHOR_ID));
    expect(await groupOf({ actor: boss.actor, courseId: older.courseId, status: "dismissed" })).toMatchObject({ reportCount: 1, lastResolvedAt: 9 });
    expect(await groupOf({ actor: boss.actor, courseId: older.courseId, status: "actioned" })).toBeUndefined();
  });

  it("shows 50 courses a page and the newest 20 notes of each", async () => {
    const db = getDb();
    const boss = await admin();
    const { courseId } = await course();
    const now = Date.now();
    const { categoryId } = (await db.select({ categoryId: courses.categoryId }).from(courses).where(eq(courses.id, courseId)).get())!;
    const many = Array.from({ length: 50 }, (_, index) => ({ id: crypto.randomUUID(), slug: `many-${crypto.randomUUID()}`, title: `Many ${index}`, ownerId: TEST_AUTHOR_ID, status: "unpublished" as const, categoryId, publishedAt: now, createdAt: now, updatedAt: now }));
    for (const row of many) {
      await db.insert(courses).values(row);
      await db.insert(courseReports).values({ id: crypto.randomUUID(), courseId: row.id, reason: "spam", createdAt: now });
    }
    for (let n = 0; n < 21; n += 1) await db.insert(courseReports).values({ id: crypto.randomUUID(), courseId, reason: "spam", note: `Note ${n}`, createdAt: n });
    const page = async (number: number) => (await call({ path: "admin/courseReport/list", actor: boss.actor, input: { page: number } })).body as unknown as { courses: Group[]; pageCount: number; total: number };
    const first = await page(1);
    expect(first.courses).toHaveLength(50);
    expect(first.pageCount).toBe(Math.ceil(first.total / 50));
    expect(first.pageCount).toBeGreaterThan(1);
    expect((await page(2)).courses.length).toBeGreaterThan(0);
    const notes = (await groupOf({ actor: boss.actor, courseId }))!.notes as { note: string }[];
    expect(notes.map((item) => item.note)).toEqual(Array.from({ length: 20 }, (_, index) => `Note ${20 - index}`));
    for (const row of many) await db.delete(courses).where(eq(courses.id, row.id));
  });

  it("dismiss closes every open report with one audit row, only while they are the ones the admin saw", async () => {
    const [{ courseId }, boss] = [await course(), await admin()];
    await report(await learner(), courseId, { reason: "other", note: "Typed text" });
    await report(await learner(), courseId);
    const dismiss = (reportCount: number) => call({ path: "admin/courseReport/dismiss", actor: boss.actor, input: { courseId, reportCount } });
    // The admin saw one; another came since.
    expect(await dismiss(1)).toMatchObject({ status: 409, body: { code: "REPORTS_CHANGED", data: { reportCount: 2 } } });
    expect((await rowsOf(courseId)).map((row) => row.status)).toEqual(["open", "open"]);
    expect(await auditOf(courseId)).toEqual([]);
    expect(await dismiss(2)).toMatchObject({ status: 200, body: { closedCount: 2 } });
    for (const row of await rowsOf(courseId)) expect(row).toMatchObject({ status: "dismissed", resolvedBy: boss.userId, resolvedAt: expect.any(Number) });
    expect(await auditOf(courseId)).toMatchObject([{ action: "admin.courseReport.dismiss", actorId: boss.userId, targetType: "course", metadataJson: JSON.stringify({ reports: 2 }) }]);
    expect(await dismiss(2)).toMatchObject({ status: 409, body: { code: "REPORT_RESOLVED" } });
    expect(await groupOf({ actor: boss.actor, courseId })).toBeUndefined();
  });

  it("dismiss takes a whole number from 1: 0 would write an audit row for nothing", async () => {
    const [{ courseId }, boss] = [await course(), await admin()];
    for (const reportCount of [0, -1, 1.5]) {
      expect(await call({ path: "admin/courseReport/dismiss", actor: boss.actor, input: { courseId, reportCount } })).toMatchObject({ status: 400, body: { code: "VALIDATION_FAILED" } });
    }
    expect(await auditOf(courseId)).toEqual([]);
  });

  it("a takedown closes that course's open reports as actioned, and no other course's; a refused one closes none", async () => {
    const [one, other, boss] = [await course(), await course(), await admin()];
    const reporter = await learner();
    await report(reporter, one.courseId);
    await report(reporter, other.courseId);
    const { version } = (await getDb().select({ version: courses.version }).from(courses).where(eq(courses.id, one.courseId)).get())!;
    const takeDown = (expectedVersion: number) => call({ path: "admin/course/takeDown", actor: boss.actor, input: { id: one.courseId, expectedVersion, reason: "Copied." } });
    expect((await takeDown(version + 1)).status).toBe(409);
    expect(await rowsOf(one.courseId)).toMatchObject([{ status: "open" }]);
    expect((await takeDown(version)).status).toBe(200);
    expect(await rowsOf(one.courseId)).toMatchObject([{ status: "actioned", resolvedBy: boss.userId }]);
    expect(await rowsOf(other.courseId)).toMatchObject([{ status: "open" }]);
  });

  it("a deleted reporter leaves the report without a name; a deleted course takes its reports along", async () => {
    const db = getDb();
    const { courseId } = await course({ publish: true });
    const reporter = (await learner()) as Actor & { userId: string };
    await report(reporter, courseId);
    await db.delete(user).where(eq(user.id, reporter.userId));
    expect(await rowsOf(courseId)).toMatchObject([{ reporterUserId: null, status: "open" }]);
    const now = Date.now();
    await db.insert(courses).values({ id: `gone-${counter}`, slug: `gone-${crypto.randomUUID()}`, title: "Gone", ownerId: TEST_AUTHOR_ID, createdAt: now, updatedAt: now });
    await db.insert(courseReports).values({ id: crypto.randomUUID(), courseId: `gone-${counter}`, reason: "spam", createdAt: now });
    await db.delete(courses).where(eq(courses.id, `gone-${counter}`));
    expect(await rowsOf(`gone-${counter}`)).toEqual([]);
  });

  it("no learner or author reaches the admin's calls", async () => {
    const { courseId } = await course();
    const author: Actor = { kind: "user", userId: TEST_AUTHOR_ID, emailVerified: true, isAdmin: false, isAuthor: true };
    for (const [path, input] of [["admin/courseReport/list", {}], ["admin/courseReport/dismiss", { courseId, reportCount: 1 }]] as const) {
      expect((await call({ path, actor: { kind: "visitor" }, input })).status).toBe(401);
      for (const actor of [await learner(), author]) expect((await call({ path, actor, input })).status).toBe(403);
    }
  });
}

// The nickname report tests, written once and run on SQLite (reports.service.test.ts) and on local D1
// (reports.d1.test.ts): the once-per-reporter key, the grouped queue read and the guarded resolve batch (report,
// group, nickname reset) must behave the same on both drivers. Each test uses its own user ids.
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { auditEvents } from "#server/db/schema/audit";
import { user } from "#server/db/schema/auth";
import { profiles } from "#server/db/schema/profiles";
import { nicknameReports } from "#server/db/schema/reports";
import { errorOf } from "#server/features/courses/tests/fixtures";
import { getMyProfile } from "#server/features/profiles";
import { createReport, listOpenReports, resolveReport } from "#server/features/reports/reports.service";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

const T0 = Date.parse("2026-12-11T03:00:00Z");
const AUTHOR_ID = "reports-author";

function actorOf(userId: string): Actor {
  return { kind: "user", userId, emailVerified: true, isAdmin: false, isAuthor: false };
}

export function defineReportTests(getDb: () => Db) {
  let counter = 0;

  interface LearnerOptions {
    db: Db;
    name: string;
  }

  async function learner(options: LearnerOptions) {
    const { db, name } = options;
    const userId = `report-${name}-${counter}`;
    await insertTestUser({ db, id: userId, emailVerified: true });
    await getMyProfile({ db, userId, now: T0 });
    const nickname = `${name}${counter}`;
    await db.update(profiles).set({ nickname }).where(eq(profiles.userId, userId));
    return { userId, nickname, actor: actorOf(userId) };
  }

  async function setup() {
    counter += 1;
    const db = getDb();
    const bad = await learner({ db, name: "Rude" });
    const first = await learner({ db, name: "Alpha" });
    const second = await learner({ db, name: "Beta" });
    return { db, bad, first, second };
  }

  interface ResolveOptions {
    db: Db;
    reportId: string;
    action: "dismiss" | "reset";
    now?: number;
  }

  function resolve(options: ResolveOptions) {
    const { db, reportId, action, now = T0 + 10_000 } = options;
    return resolveReport({ db, actorId: AUTHOR_ID, requestId: "req-1", input: { reportId, action }, now });
  }

  interface QueueForOptions {
    db: Db;
    nickname: string;
  }

  async function queueFor(options: QueueForOptions) {
    const { db, nickname } = options;
    return (await listOpenReports({ db })).reports.filter((report) => report.nickname === nickname);
  }

  it("reports a nickname by its text, any case, and refuses the same reporter twice, yourself and an unknown one", async () => {
    const { db, bad, first } = await setup();
    expect(await createReport({ db, actor: first.actor, input: { nickname: bad.nickname.toLowerCase() }, now: T0 })).toEqual({ reported: true });
    const rows = await db.select().from(nicknameReports).where(eq(nicknameReports.reportedUserId, bad.userId)).all();
    expect(rows).toMatchObject([{ reporterUserId: first.userId, nickname: bad.nickname, status: "open", resolvedAt: null }]);

    expect(await errorOf(createReport({ db, actor: first.actor, input: { nickname: bad.nickname }, now: T0 + 1 }))).toMatchObject({ code: "ALREADY_REPORTED", status: 409 });
    expect(await errorOf(createReport({ db, actor: bad.actor, input: { nickname: bad.nickname }, now: T0 }))).toMatchObject({ code: "REPORT_SELF", status: 400 });
    expect(await errorOf(createReport({ db, actor: first.actor, input: { nickname: `Nobody${counter}` }, now: T0 }))).toMatchObject({ code: "NICKNAME_NOT_FOUND", status: 404 });
    expect(await errorOf(createReport({ db, actor: { kind: "visitor" }, input: { nickname: bad.nickname }, now: T0 }))).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("the table refuses a self-report and a second report from one reporter, even past the service", async () => {
    const { db, bad, first } = await setup();
    const row = { reportedUserId: bad.userId, nickname: bad.nickname, createdAt: T0 };
    await expect(db.insert(nicknameReports).values({ ...row, id: crypto.randomUUID(), reporterUserId: bad.userId })).rejects.toThrow();
    await db.insert(nicknameReports).values({ ...row, id: crypto.randomUUID(), reporterUserId: first.userId });
    await expect(db.insert(nicknameReports).values({ ...row, id: crypto.randomUUID(), reporterUserId: first.userId })).rejects.toThrow();
  });

  it("the queue groups one learner's nickname, oldest first, and says when the learner changed it since", async () => {
    const { db, bad, first, second } = await setup();
    await createReport({ db, actor: first.actor, input: { nickname: bad.nickname }, now: T0 });
    await createReport({ db, actor: second.actor, input: { nickname: bad.nickname }, now: T0 + 5000 });
    expect(await queueFor({ db, nickname: bad.nickname })).toEqual([
      { reportId: expect.any(String), nickname: bad.nickname, stillInUse: true, reportCount: 2, firstReportedAt: T0, lastReportedAt: T0 + 5000 },
    ]);
    const [group] = await queueFor({ db, nickname: bad.nickname });
    const oldest = await db.select().from(nicknameReports).where(eq(nicknameReports.reporterUserId, first.userId)).get();
    expect(group?.reportId).toBe(oldest?.id);

    await db.update(profiles).set({ nickname: `Kind${counter}` }).where(eq(profiles.userId, bad.userId));
    expect((await queueFor({ db, nickname: bad.nickname }))[0]?.stillInUse).toBe(false);
  });

  it("dismiss closes every open report of that nickname once, with an audit event; a second decision is 409", async () => {
    const { db, bad, first, second } = await setup();
    await createReport({ db, actor: first.actor, input: { nickname: bad.nickname }, now: T0 });
    await createReport({ db, actor: second.actor, input: { nickname: bad.nickname }, now: T0 + 1 });
    const [group] = await queueFor({ db, nickname: bad.nickname });

    expect(await resolve({ db, reportId: group!.reportId, action: "dismiss" })).toEqual({ status: "dismissed", resolvedCount: 2, newNickname: null });
    expect(await queueFor({ db, nickname: bad.nickname })).toEqual([]);
    const rows = await db.select().from(nicknameReports).where(eq(nicknameReports.reportedUserId, bad.userId)).all();
    expect(rows.map((row) => [row.status, row.resolvedAt])).toEqual([["dismissed", T0 + 10_000], ["dismissed", T0 + 10_000]]);
    expect((await db.select().from(profiles).where(eq(profiles.userId, bad.userId)).get())?.nickname).toBe(bad.nickname);
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.targetId, group!.reportId)).all();
    expect(audit).toMatchObject([{ actorId: AUTHOR_ID, action: "report.dismiss", targetType: "nickname_report", requestId: "req-1" }]);
    expect(audit[0]?.metadataJson).not.toContain(bad.nickname);

    expect(await errorOf(resolve({ db, reportId: group!.reportId, action: "reset" }))).toMatchObject({ code: "REPORT_RESOLVED", status: 409 });
    expect(await errorOf(resolve({ db, reportId: crypto.randomUUID(), action: "dismiss" }))).toMatchObject({ code: "REPORT_NOT_FOUND", status: 404 });
  });

  it("reset gives a starting nickname the learner may change at once, closes the group as actioned, and moves the version", async () => {
    const { db, bad, first, second } = await setup();
    await db.update(profiles).set({ nicknameChangedAt: T0 - 1000 }).where(eq(profiles.userId, bad.userId));
    const before = await getMyProfile({ db, userId: bad.userId, now: T0 });
    expect(before.nextNicknameChangeAt).not.toBeNull();
    await createReport({ db, actor: first.actor, input: { nickname: bad.nickname }, now: T0 });
    await createReport({ db, actor: second.actor, input: { nickname: bad.nickname }, now: T0 + 1 });
    const [group] = await queueFor({ db, nickname: bad.nickname });

    const result = await resolve({ db, reportId: group!.reportId, action: "reset" });
    expect(result).toMatchObject({ status: "actioned", resolvedCount: 2 });
    expect(result.newNickname).toMatch(/^Learner\d{4}$/);
    const after = await getMyProfile({ db, userId: bad.userId, now: T0 + 20_000 });
    expect(after).toMatchObject({ nickname: result.newNickname, nicknameChangedAt: null, nextNicknameChangeAt: null, version: before.version + 1 });
    const statuses = await db.select({ status: nicknameReports.status }).from(nicknameReports).where(eq(nicknameReports.reportedUserId, bad.userId)).all();
    expect(statuses.map((row) => row.status)).toEqual(["actioned", "actioned"]);
    expect((await db.select().from(auditEvents).where(eq(auditEvents.targetId, group!.reportId)).all()).map((row) => row.action)).toEqual(["report.reset"]);
    // The old nickname is free again, and a report of the new one is a new report.
    expect(await createReport({ db, actor: first.actor, input: { nickname: result.newNickname! }, now: T0 + 30_000 })).toEqual({ reported: true });
  });

  it("a reset of a nickname the learner changed since is 409 and changes nothing; dismiss still closes it", async () => {
    const { db, bad, first } = await setup();
    await createReport({ db, actor: first.actor, input: { nickname: bad.nickname }, now: T0 });
    const [group] = await queueFor({ db, nickname: bad.nickname });
    await db.update(profiles).set({ nickname: `Fixed${counter}` }).where(eq(profiles.userId, bad.userId));

    expect(await errorOf(resolve({ db, reportId: group!.reportId, action: "reset" }))).toMatchObject({ code: "NICKNAME_CHANGED", status: 409 });
    expect((await db.select().from(profiles).where(eq(profiles.userId, bad.userId)).get())?.nickname).toBe(`Fixed${counter}`);
    expect(await queueFor({ db, nickname: bad.nickname })).toHaveLength(1);
    expect(await db.select().from(auditEvents).where(eq(auditEvents.targetId, group!.reportId)).all()).toEqual([]);
    expect(await resolve({ db, reportId: group!.reportId, action: "dismiss" })).toMatchObject({ status: "dismissed", resolvedCount: 1 });
  });

  it("a deleted reported learner takes their reports along; a deleted reporter leaves the report for the author", async () => {
    const { db, bad, first, second } = await setup();
    await createReport({ db, actor: first.actor, input: { nickname: bad.nickname }, now: T0 });
    await createReport({ db, actor: bad.actor, input: { nickname: second.nickname }, now: T0 });
    await db.delete(user).where(eq(user.id, first.userId));
    expect(await queueFor({ db, nickname: bad.nickname })).toMatchObject([{ reportCount: 1 }]);
    await db.delete(user).where(eq(user.id, bad.userId));
    expect(await queueFor({ db, nickname: bad.nickname })).toEqual([]);
    // bad's own report of second stays, with no reporter.
    expect(await queueFor({ db, nickname: second.nickname })).toMatchObject([{ reportCount: 1 }]);
    const kept = await db.select().from(nicknameReports).where(eq(nicknameReports.reportedUserId, second.userId)).get();
    expect(kept?.reporterUserId).toBeNull();
  });

  it("two decisions at once on one report: one wins, the other is 409 and changes nothing", async () => {
    const { db, bad, first } = await setup();
    await createReport({ db, actor: first.actor, input: { nickname: bad.nickname }, now: T0 });
    const [group] = await queueFor({ db, nickname: bad.nickname });
    const results = await Promise.allSettled([resolve({ db, reportId: group!.reportId, action: "dismiss" }), resolve({
      db,
      reportId: group!.reportId,
      action: "reset",
    })]);
    const won = results.filter((result) => result.status === "fulfilled");
    const lost = results.filter((result) => result.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost.map((result) => (result as PromiseRejectedResult).reason)).toMatchObject([{ code: "REPORT_RESOLVED" }]);
    expect(await db.select().from(auditEvents).where(eq(auditEvents.targetId, group!.reportId)).all()).toHaveLength(1);
  });
}

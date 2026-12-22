// The account deletion tests, written once and run on SQLite (accounts.service.test.ts) and on local D1
// (accounts.d1.test.ts): the cascade, the guarded user delete and the outbox and audit statements in one batch must
// behave the same on both drivers. Each test uses its own random user ids, so a substring search finds only that user.
import { eq, inArray, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { auditEvents } from "#server/db/schema/audit";
import { user, verification } from "#server/db/schema/auth";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
import { categories, courses } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { pointEvents, pointReplays } from "#server/db/schema/points";
import { nicknameReports } from "#server/db/schema/reports";
import { deleteAccount } from "#server/features/accounts/accounts.service";
import { RECENT_SIGN_IN_MS } from "#server/features/accounts/accounts.rules";
import { issueCertificate, T0 } from "#server/features/certificates/tests/fixtures";
import { verifyCertificate } from "#server/features/certificates";
import { createCourse } from "#server/features/courses/courses.service";
import { createSection } from "#server/features/courses/sections.service";
import { authorContext, errorOf } from "#server/features/courses/tests/fixtures";
import { getAllTimeBoard, getWeeklyBoard } from "#server/features/leaderboard/leaderboard.service";
import { deliverOutbox } from "#server/features/outbox";
import { getMyProfile } from "#server/features/profiles";
import { createReport, resolveReport } from "#server/features/reports/reports.service";
import { createMemoryFileStore } from "#server/testing/files";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { cambodiaLocalDate, cambodiaWeekStart } from "#server/utils/time";

const NOW = T0 + 60_000;

interface DeleterOptions {
  userId: string;
  signedInAt?: number | undefined;
}

/** A learner's actor with a session that signed in a minute ago. */
function deleter(options: DeleterOptions): Actor {
  const { userId, signedInAt = NOW - 60_000 } = options;
  return { kind: "user", userId, emailVerified: true, isAdmin: false, isAuthor: false, signedInAt };
}

interface RowsHoldingOptions {
  db: Db;
  text: string;
}

/** Every value in every table that holds this text, as "table: row". Reads whole tables (test databases are small). */
async function rowsHolding(options: RowsHoldingOptions) {
  const { db, text } = options;
  const tables = await db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table'
    and name not like 'sqlite_%' and name not like '_cf_%' and name not like 'd1_%' and name not like '__drizzle%'`);
  const found: string[] = [];
  for (const { name } of tables) {
    const rows = await db.all<Record<string, unknown>>(sql.raw(`select * from "${name}"`));
    for (const row of rows) {
      if (Object.values(row).some((value) => typeof value === "string" && value.includes(text))) found.push(`${name}: ${JSON.stringify(row)}`);
    }
  }
  return found;
}

interface NewUserOptions {
  db: Db;
  emailVerified?: boolean;
}

async function newUser(options: NewUserOptions) {
  const { db, emailVerified = true } = options;
  const userId = crypto.randomUUID();
  await insertTestUser({ db, id: userId, emailVerified });
  const profile = await getMyProfile({ db, userId, now: T0 });
  return { userId, nickname: profile.nickname, actor: deleter({ userId }) };
}

export function defineAccountTests(getDb: () => Db) {
  let counter = 0;

  /** A learner with rows in every learner table: a passed course and its certificate, reports by and about them. */
  async function richLearner() {
    counter += 1;
    const db = getDb();
    const userId = crypto.randomUUID();
    const { certificate } = await issueCertificate({ db, key: `delete-me-${counter}-${userId.slice(0, 8)}`, userId });
    const nickname = (await getMyProfile({ db, userId, now: T0 })).nickname;
    await db.insert(pointReplays).values({ userId, replayedAt: T0 });
    // A password reset they asked for and never used: Better Auth keeps the user id as the token row's value.
    await db.insert(verification).values({
      id: crypto.randomUUID(),
      identifier: `reset-password:${crypto.randomUUID()}`,
      value: userId,
      expiresAt: new Date(NOW + 3_600_000),
      createdAt: new Date(T0),
      updatedAt: new Date(T0),
    });
    const other = await newUser({ db });
    const third = await newUser({ db });
    // About them: one report the author dismissed (its audit row names them) and one still open. By them: one report.
    await createReport({ db, actor: other.actor, input: { nickname }, now: T0 });
    const [about] = await db.select().from(nicknameReports).where(eq(nicknameReports.reportedUserId, userId)).all();
    await resolveReport({ db, actorId: "author-1", requestId: null, input: { reportId: about!.id, action: "dismiss" }, now: T0 + 1 });
    await createReport({ db, actor: third.actor, input: { nickname }, now: T0 + 2 });
    await createReport({ db, actor: deleter({ userId }), input: { nickname: other.nickname }, now: T0 + 3 });
    // Emails to them, sent and unsent, and one to someone else.
    const email = `${userId}@example.com`;
    await db.insert(outboxMessages).values([
      { id: crypto.randomUUID(), kind: "email", payloadJson: JSON.stringify({ to: email.toUpperCase(), subject: "Verify", text: "x" }), nextAttemptAt: T0, createdAt: T0 },
      { id: crypto.randomUUID(), kind: "email", payloadJson: JSON.stringify({ to: email, subject: "Reset", text: "x" }), status: "sent", sentAt: T0, nextAttemptAt: T0, createdAt: T0 },
      { id: crypto.randomUUID(), kind: "email", payloadJson: JSON.stringify({ to: `${other.userId}@example.com`, subject: "Verify", text: "x" }), nextAttemptAt: T0, createdAt: T0 },
    ]);
    return { db, userId, nickname, certificate, other };
  }

  it("deletes every row that holds the learner's id, keeps the report they filed without a reporter, and queues the PDF delete", async () => {
    const { db, userId, certificate, other } = await richLearner();
    expect((await rowsHolding({ db, text: userId })).length).toBeGreaterThan(10);

    const delivered: string[][] = [];
    expect(await deleteAccount({ db, actor: deleter({ userId }), requestId: "req-del", now: NOW, afterCommit: (ids) => delivered.push(ids) })).toEqual({ deleted: true });

    expect(await rowsHolding({ db, text: userId })).toEqual([]);
    // The report they filed stays for the author, with no reporter.
    const filed = await db.select().from(nicknameReports).where(eq(nicknameReports.reportedUserId, other.userId)).all();
    expect(filed).toMatchObject([{ reporterUserId: null, status: "open" }]);
    // Someone else's email stays.
    const emails = await db.select().from(outboxMessages).where(eq(outboxMessages.kind, "email")).all();
    expect(emails.filter((row) => row.payloadJson.includes(other.userId))).toHaveLength(1);
    // Their email in any case is gone too (the unsent one was written in capitals).
    expect(emails.filter((row) => row.payloadJson.toLowerCase().includes(userId))).toEqual([]);
    // The cached PDF is deleted through the outbox, after the commit.
    const [ids] = delivered;
    expect(ids).toHaveLength(1);
    const message = await db.select().from(outboxMessages).where(eq(outboxMessages.id, ids![0]!)).get();
    expect(message).toMatchObject({ kind: "r2_delete", payloadJson: JSON.stringify({ key: `certificates/${certificate.id}.pdf` }) });
    const { store, files } = createMemoryFileStore();
    await store.put(`certificates/${certificate.id}.pdf`, new Uint8Array([1]), "application/pdf");
    await deliverOutbox({ db, senders: { email: async () => {}, r2Delete: async ({ key }) => store.delete(key) }, now: NOW, ids: ids! });
    expect(files.size).toBe(0);
    // The deletion is audited, naming no user; the older report audit row stays without their id.
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.action, "account.delete")).all();
    expect(audit.find((row) => row.requestId === "req-del")).toMatchObject({ actorId: null, targetType: "account", metadataJson: JSON.stringify({ certificates: 1 }) });
    const dismissed = await db.select().from(auditEvents).where(eq(auditEvents.action, "report.dismiss")).all();
    expect(dismissed.some((row) => row.metadataJson === JSON.stringify({ reportedUserId: "deleted-user" }))).toBe(true);
  });

  it("their verify link then shows not found", async () => {
    const { db, userId, certificate } = await richLearner();
    expect(await verifyCertificate({ db, id: certificate.id })).toMatchObject({ fullName: "Dara Sok" });
    await deleteAccount({ db, actor: deleter({ userId }), requestId: null, now: NOW, afterCommit: () => {} });
    expect(await errorOf(verifyCertificate({ db, id: certificate.id }))).toMatchObject({ code: "CERTIFICATE_NOT_FOUND", status: 404 });
  });

  it("they drop off the weekly and all-time boards at once", async () => {
    const { db, userId, nickname, other } = await richLearner();
    const onBoards = async () => {
      const weekly = await getWeeklyBoard({ db, actor: other.actor, now: NOW });
      const allTime = await getAllTimeBoard({ db, actor: other.actor });
      return [weekly.entries, allTime.entries].map((entries) => entries.some((entry) => entry.nickname === nickname));
    };
    expect(await onBoards()).toEqual([true, true]);
    await deleteAccount({ db, actor: deleter({ userId }), requestId: null, now: NOW, afterCommit: () => {} });
    expect(await onBoards()).toEqual([false, false]);
  });

  it("refuses an admin, and the guard in the statement keeps the row even if the session missed the flag", async () => {
    const db = getDb();
    const admin = await newUser({ db });
    await db.update(user).set({ isAdmin: true }).where(eq(user.id, admin.userId));
    const asAdmin: Actor = { kind: "user", userId: admin.userId, emailVerified: true, isAdmin: true, isAuthor: false, signedInAt: NOW - 1000 };
    expect(await errorOf(deleteAccount({ db, actor: asAdmin, requestId: null, now: NOW, afterCommit: () => {} }))).toMatchObject({ code: "ADMIN_ACCOUNT", status: 403 });
    // Past the service check: the statement itself changes no admin row, so the batch rolls back.
    expect(await errorOf(deleteAccount({ db, actor: admin.actor, requestId: null, now: NOW, afterCommit: () => {} }))).toMatchObject({ code: "ADMIN_ACCOUNT", status: 403 });
    expect(await db.select().from(user).where(eq(user.id, admin.userId)).get()).toBeDefined();
    expect((await rowsHolding({ db, text: admin.userId })).length).toBeGreaterThan(0);
  });

  it("deletes an author's drafts, their files, profile and requests with the account", async () => {
    const db = getDb();
    const author = await newUser({ db });
    const context = { ...authorContext(db), actorId: author.userId };
    const first = await createCourse({ ...context, input: { title: "Draft one" } });
    const second = await createCourse({ ...context, input: { title: "Draft two" } });
    await createSection({ ...context, input: { courseId: first.id, title: "Part" } });
    await db.update(courses).set({ coverKey: "covers/account-delete.png" }).where(eq(courses.id, first.id));
    await db.insert(authorProfiles).values({ userId: author.userId, publicName: "Leaving Author", updatedAt: NOW });
    await db.insert(authorApplications).values({ id: `app-${author.userId}`, userId: author.userId, publicName: "Leaving Author", teaches: "SQL", createdAt: NOW, updatedAt: NOW });

    const sent: string[] = [];
    expect(await deleteAccount({ db, actor: author.actor, requestId: null, now: NOW, afterCommit: (ids) => sent.push(...ids) })).toEqual({ deleted: true });
    expect(await db.select().from(courses).where(inArray(courses.id, [first.id, second.id]))).toEqual([]);
    expect(await rowsHolding({ db, text: author.userId })).toEqual([]);
    // The cover's R2 delete waits in the outbox.
    const queued = await db.select({ payload: outboxMessages.payloadJson }).from(outboxMessages).where(inArray(outboxMessages.id, sent));
    expect(queued.map((row) => row.payload).join()).toContain("covers/account-delete.png");
  });

  it.each(["published", "unpublished"] as const)("refuses while the caller owns a %s course, and keeps their drafts too", async (status) => {
    const db = getDb();
    const author = await newUser({ db });
    const context = { ...authorContext(db), actorId: author.userId };
    const draft = await createCourse({ ...context, input: { title: "Still a draft" } });
    const live = await createCourse({ ...context, input: { title: "Left draft" } });
    const [category] = await db.insert(categories).values({ id: `cat-${live.id}`, name: `Cat ${live.id}`, slug: `cat-${live.id}`, createdAt: NOW, updatedAt: NOW }).returning();
    await db.update(courses).set({ status, publishedAt: NOW, categoryId: category!.id }).where(eq(courses.id, live.id));
    // Whatever the author status is now: a learner's actor is refused the same way.
    expect(await errorOf(deleteAccount({ db, actor: author.actor, requestId: null, now: NOW, afterCommit: () => {} }))).toMatchObject({ code: "AUTHOR_HAS_COURSES", status: 403 });
    expect((await db.select().from(courses).where(eq(courses.ownerId, author.userId))).map((row) => row.id).sort()).toEqual([draft.id, live.id].sort());
    expect(await db.select().from(user).where(eq(user.id, author.userId)).get()).toBeDefined();
  });

  it("needs a sign-in within 24 hours", async () => {
    const db = getDb();
    const learner = await newUser({ db });
    const stale = deleter({ userId: learner.userId, signedInAt: NOW - RECENT_SIGN_IN_MS });
    expect(await errorOf(deleteAccount({ db, actor: stale, requestId: null, now: NOW, afterCommit: () => {} }))).toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });
    const unknown: Actor = { kind: "user", userId: learner.userId, emailVerified: true, isAdmin: false, isAuthor: false };
    expect(await errorOf(deleteAccount({ db, actor: unknown, requestId: null, now: NOW, afterCommit: () => {} }))).toMatchObject({ code: "REAUTH_REQUIRED", status: 403 });
    expect(await db.select().from(user).where(eq(user.id, learner.userId)).get()).toBeDefined();
    const recent = deleter({ userId: learner.userId, signedInAt: NOW - RECENT_SIGN_IN_MS + 1 });
    expect(await deleteAccount({ db, actor: recent, requestId: null, now: NOW, afterCommit: () => {} })).toEqual({ deleted: true });
    expect(await db.select().from(user).where(eq(user.id, learner.userId)).get()).toBeUndefined();
  });

  it("a second delete (a double click) finds the account gone and succeeds", async () => {
    const db = getDb();
    const learner = await newUser({ db });
    await deleteAccount({ db, actor: learner.actor, requestId: null, now: NOW, afterCommit: () => {} });
    expect(await deleteAccount({ db, actor: learner.actor, requestId: null, now: NOW, afterCommit: () => {} })).toEqual({ deleted: true });
  });

  it("refuses a visitor", async () => {
    const db = getDb();
    expect(await errorOf(deleteAccount({ db, actor: { kind: "visitor" }, requestId: null, now: NOW, afterCommit: () => {} }))).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("a heavy learner with hundreds of rows deletes in one batch, in time", async () => {
    const { db, userId } = await richLearner();
    const rows = Array.from({ length: 600 }, (_, index) => {
      const at = T0 - index * 60 * 60 * 1000;
      return { id: crypto.randomUUID(), userId, reason: "lesson_done" as const, itemKey: `lesson-${index}`, points: 10, localDate: cambodiaLocalDate(at), weekStart: cambodiaWeekStart(at), createdAt: at };
    });
    // D1 allows 100 bound parameters a query: 8 columns, so 12 rows an insert.
    for (let start = 0; start < rows.length; start += 12) await db.insert(pointEvents).values(rows.slice(start, start + 12));
    const started = performance.now();
    await deleteAccount({ db, actor: deleter({ userId }), requestId: null, now: NOW, afterCommit: () => {} });
    expect(performance.now() - started).toBeLessThan(5000);
    expect(await rowsHolding({ db, text: userId })).toEqual([]);
  });
}

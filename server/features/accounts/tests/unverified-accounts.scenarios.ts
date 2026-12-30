// The removal of accounts nobody verified (decision 0091), written once and run on SQLite and on local D1: the guarded
// delete must roll the whole batch back on both drivers.
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { chooseLinkSteps, verifyByPasswordSteps } from "#server/auth/account-rows";
import { auditEvents } from "#server/db/schema/audit";
import { account as logins, user, verification } from "#server/db/schema/auth";
import { courses } from "#server/db/schema/courses";
import { outboxMessages } from "#server/db/schema/outbox";
import { profiles } from "#server/db/schema/profiles";
import { deleteOldUnverifiedAccounts, removeUnverifiedAccount } from "#server/features/accounts/unverified-accounts.service";
import { auditEventStatement } from "#server/features/audit";
import { createCourse } from "#server/features/courses/courses.service";
import { authorContext } from "#server/features/courses/tests/fixtures";
import { getMyProfile } from "#server/features/profiles";
import { insertTestUser } from "#server/testing/users";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";

const DAY = 24 * 60 * 60 * 1000;
export const NOW = Date.parse("2026-12-30T03:00:00Z");

interface NewAccountOptions {
  db: Db;
  createdAt?: number;
  values?: Partial<typeof user.$inferInsert>;
}

/** An unverified account with a row in each table the removal cleans. */
async function newAccount(options: NewAccountOptions) {
  const { db, createdAt = NOW, values = {} } = options;
  const userId = crypto.randomUUID();
  const email = `${userId}@example.com`;
  const at = new Date(NOW);
  await insertTestUser({ db, id: userId });
  await db.update(user).set({ createdAt: new Date(createdAt), ...values }).where(eq(user.id, userId));
  await getMyProfile({ db, userId, now: NOW });
  await db.insert(outboxMessages).values({ id: userId, kind: "email", payloadJson: JSON.stringify({ to: email, subject: "Verify", text: "x" }), nextAttemptAt: NOW, createdAt: NOW });
  await db.insert(verification).values({ id: userId, identifier: `reset-password:${userId}`, value: userId, expiresAt: at, createdAt: at, updatedAt: at });
  await auditEventStatement({ db, actorId: userId, action: "account.delete", targetType: "account", targetId: userId, metadata: {}, requestId: userId, now: NOW });
  return { userId, email };
}

/** How many rows are left of what newAccount made; the audit row stays, without the id. */
async function rowsOf(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return {
    user: await db.$count(user, eq(user.id, userId)),
    profile: await db.$count(profiles, eq(profiles.userId, userId)),
    emails: await db.$count(outboxMessages, eq(outboxMessages.id, userId)),
    resets: await db.$count(verification, eq(verification.value, userId)),
    audit: await db.$count(auditEvents, eq(auditEvents.actorId, userId)),
  };
}

const ALL = { user: 1, profile: 1, emails: 1, resets: 1, audit: 1 };
const NONE = { user: 0, profile: 0, emails: 0, resets: 0, audit: 0 };

export function defineUnverifiedAccountTests(getDb: () => Db) {
  it("removes the account with its emails, reset tokens and id in the audit log", async () => {
    const db = getDb();
    const account = await newAccount({ db });
    const other = await newAccount({ db });
    expect(await removeUnverifiedAccount({ db, ...account })).toBe(true);
    expect(await rowsOf({ db, userId: account.userId })).toEqual(NONE);
    expect(await rowsOf({ db, userId: other.userId })).toEqual(ALL);
    expect(await removeUnverifiedAccount({ db, ...account })).toBe(false);
  });

  it("keeps everything when the verification lands between the read and the removal", async () => {
    const db = getDb();
    const account = await newAccount({ db });
    await runBatch({ db, steps: verifyByPasswordSteps({ db, userId: account.userId, now: NOW }) });
    expect(await removeUnverifiedAccount({ db, ...account })).toBe(false);
    // The saved password itself ended the links.
    expect(await rowsOf({ db, userId: account.userId })).toEqual({ ...ALL, resets: 0 });
  });

  it("a saved password verifies its own account only, and is then its only login", async () => {
    const db = getDb();
    const account = await newAccount({ db });
    const other = await newAccount({ db });
    const at = new Date(NOW);
    for (const { userId } of [account, other]) {
      for (const providerId of ["credential", "google"]) await db.insert(logins).values({ id: `${providerId}-${userId}`, accountId: userId, providerId, userId, createdAt: at, updatedAt: at });
    }
    await runBatch({ db, steps: verifyByPasswordSteps({ db, userId: account.userId, now: NOW }) });
    const stateOf = async (userId: string) => ({
      verified: (await db.select({ verified: user.emailVerified }).from(user).where(eq(user.id, userId)).get())?.verified,
      logins: (await db.select({ provider: logins.providerId }).from(logins).where(eq(logins.userId, userId)).all()).map((row) => row.provider).sort(),
    });
    expect(await stateOf(account.userId)).toEqual({ verified: true, logins: ["credential"] });
    expect(await stateOf(other.userId)).toEqual({ verified: false, logins: ["credential", "google"] });
    await expect(runBatch({ db, steps: verifyByPasswordSteps({ db, userId: "gone", now: NOW }) })).rejects.toSatisfy(isBatchGuardError);
  });

  it("a link is written only while its account is unverified and not an admin's", async () => {
    const db = getDb();
    const link = (userId: string) => runBatch({ db, steps: chooseLinkSteps({ db, userId, token: crypto.randomUUID(), now: NOW, expiresAt: NOW + DAY }) });
    const waiting = await newAccount({ db });
    await link(waiting.userId);
    expect(await rowsOf({ db, userId: waiting.userId })).toEqual({ ...ALL, resets: 2 });
    for (const values of [{ emailVerified: true }, { isAdmin: true }]) {
      const { userId } = await newAccount({ db, values });
      await expect(link(userId)).rejects.toSatisfy(isBatchGuardError);
      expect(await rowsOf({ db, userId })).toEqual(ALL);
    }
  });

  it("the daily step deletes at 24 hours, skips the ones it must keep, and may run twice", async () => {
    const db = getDb();
    const old = { db, createdAt: NOW - DAY };
    const deleted = await newAccount(old);
    const young = await newAccount({ db, createdAt: NOW - DAY + 1 });
    const verified = await newAccount({ ...old, values: { emailVerified: true } });
    const admin = await newAccount({ ...old, values: { isAdmin: true } });
    const suspended = await newAccount({ ...old, values: { suspendedAt: new Date(NOW), suspendedReason: "Spam", suspendedBy: "admin" } });
    const author = await newAccount({ ...old, values: { authorStatus: "active" } });
    const revoked = await newAccount({ ...old, values: { authorStatus: "revoked", authorRevokedReason: "Copied" } });
    const owner = await newAccount(old);
    const { id: courseId } = await createCourse({ ...authorContext(db), input: { title: `Owned ${owner.userId}` } });
    await db.update(courses).set({ ownerId: owner.userId }).where(eq(courses.id, courseId));

    expect(await deleteOldUnverifiedAccounts({ db, now: NOW })).toEqual({ deleted: 1, skipped: 5 });
    expect(await rowsOf({ db, userId: deleted.userId })).toEqual(NONE);
    for (const { userId } of [young, verified, admin, suspended, author, revoked, owner]) expect(await rowsOf({ db, userId })).toEqual(ALL);
    expect(await deleteOldUnverifiedAccounts({ db, now: NOW })).toEqual({ deleted: 0, skipped: 5 });
  });
}

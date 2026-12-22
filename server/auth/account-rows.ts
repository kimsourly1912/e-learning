import { and, eq, lte, or, sql } from "drizzle-orm";
import { session, user, verification } from "#server/db/schema/auth";
import type { Db } from "#server/utils/db";

// The only app code, besides Better Auth itself, that touches the user, session and verification tables (security.md
// "Auth": features never read them). Account deletion (plan M13) and the daily cleanup job call these.

export interface UserRowOptions {
  db: Db;
  userId: string;
}

/** The email the account signs in with, or null. Account deletion drops the outbox emails sent to it. */
export async function findUserEmail(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db.select({ email: user.email }).from(user).where(eq(user.id, userId)).get();
  return row?.email ?? null;
}

/**
 * The user's author status right now, or null when the user row is gone. The API key actor (M22) reads it on every
 * call, so a key stops working the moment its user stops being an author.
 */
export async function findAuthorStatus(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db.select({ authorStatus: user.authorStatus }).from(user).where(eq(user.id, userId)).get();
  return row?.authorStatus ?? null;
}

/** Whether the user is a platform admin right now. */
export async function isAdminUser(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db.select({ isAdmin: user.isAdmin }).from(user).where(eq(user.id, userId)).get();
  return row?.isAdmin === true;
}

const accountFacts = {
  id: user.id,
  email: user.email,
  emailVerified: user.emailVerified,
  authorStatus: user.authorStatus,
  createdAt: user.createdAt,
};

interface AccountRow {
  id: string;
  email: string;
  emailVerified: boolean;
  authorStatus: "none" | "active" | "revoked";
  createdAt: Date;
}

function toAccount(row: AccountRow | undefined) {
  return row ? { ...row, createdAt: row.createdAt.getTime() } : null;
}

/** What the authors feature needs to know about an applicant (M27), or null when the account is gone. */
export async function findAccountById(options: UserRowOptions) {
  const { db, userId } = options;
  return toAccount(await db.select(accountFacts).from(user).where(eq(user.id, userId)).get());
}

/** The account with this email (Better Auth stores emails in lower case), or null. For the admin's grant only. */
export async function findAccountByEmail(options: { db: Db; email: string }) {
  const { db, email } = options;
  return toAccount(await db.select(accountFacts).from(user).where(eq(user.email, email.toLowerCase())).get());
}

/** Where the "new author request" email goes: every admin with a verified email. */
export async function listAdminEmails(db: Db) {
  const rows = await db.select({ email: user.email }).from(user).where(and(eq(user.isAdmin, true), eq(user.emailVerified, true))).all();
  return rows.map((row) => row.email);
}

function mayBecomeAuthor(userId: string) {
  return and(eq(user.id, userId), eq(user.authorStatus, "none"), eq(user.emailVerified, true));
}

/** Makes the account an author. Zero rows (the caller guards) unless it is verified and was never an author. */
export function activateAuthorStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.update(user).set({ authorStatus: "active" }).where(mayBecomeAuthor(userId));
}

/**
 * Changes nothing, but counts one row only while the account may still become an author: a guard inside the batch that
 * writes a new application, so a grant made at the same moment can't leave a waiting request on an author.
 */
export function confirmMayBecomeAuthorStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.update(user).set({ authorStatus: sql`${user.authorStatus}` }).where(mayBecomeAuthor(userId));
}

/**
 * Changes nothing, but counts one row only while the user is an active author: a guard inside the batch that saves a
 * device upload (M26), which can start minutes before it commits.
 */
export function confirmActiveAuthorStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.update(user).set({ authorStatus: sql`${user.authorStatus}` }).where(and(eq(user.id, userId), eq(user.authorStatus, "active")));
}

/**
 * Deletes the user row. Every learner table, the sessions and the logins go with it through `on delete cascade`;
 * a report the user filed keeps its row with no reporter (data-model.md "Delete and lifecycle rules"). Guarded:
 * an admin account is never deleted by this statement, so it changes zero rows for them. A course the user still owns
 * stops it with a foreign key error (courses.owner_id is `restrict`).
 */
export function deleteUserStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.delete(user).where(and(eq(user.id, userId), eq(user.isAdmin, false)));
}

/**
 * The user's pending password reset tokens: Better Auth stores them with the user id as the value (identifier
 * `reset-password:<token>`). Account deletion removes them in its batch, so no row keeps the id until the daily job.
 */
export function deleteUserVerificationsStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.delete(verification).where(eq(verification.value, userId));
}

export interface ExpiredRowsOptions {
  db: Db;
  now: number;
}

/** Sessions past their idle or absolute limit. They already can't sign anyone in; this only removes the rows. */
export function deleteExpiredSessionsStatement(options: ExpiredRowsOptions) {
  const { db, now } = options;
  const at = new Date(now);
  return db.delete(session).where(or(lte(session.expiresAt, at), lte(session.absoluteExpiresAt, at)));
}

/** Email verification and password reset tokens past their expiry. */
export function deleteExpiredVerificationsStatement(options: ExpiredRowsOptions) {
  const { db, now } = options;
  return db.delete(verification).where(lte(verification.expiresAt, new Date(now)));
}

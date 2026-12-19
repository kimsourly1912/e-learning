import { and, eq, lte, or } from "drizzle-orm";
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
 * Whether the user is the author right now, or null when the user row is gone. The API key actor (M22) reads it on every
 * call, so a key stops working the moment its user stops being the author.
 */
export async function findUserIsAuthor(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db.select({ isAuthor: user.isAuthor }).from(user).where(eq(user.id, userId)).get();
  return row ? row.isAuthor === true : null;
}

/**
 * Deletes the user row. Every learner table, the sessions and the logins go with it through `on delete cascade`;
 * a report the user filed keeps its row with no reporter (data-model.md "Delete and lifecycle rules"). Guarded:
 * the author account is never deleted by this statement, so it changes zero rows for them.
 */
export function deleteUserStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.delete(user).where(and(eq(user.id, userId), eq(user.isAuthor, false)));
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

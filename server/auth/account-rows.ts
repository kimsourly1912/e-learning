import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { AnyColumn, SQL, SQLWrapper } from "drizzle-orm";
import { account, session, user, verification } from "#server/db/schema/auth";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";

// The only app code, besides Better Auth itself, that touches the user, session, account and verification tables (security.md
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

/** The one meaning of "is an author now" outside a session (M28, decision 0068): active, and not suspended. */
const activeAuthor = and(eq(user.authorStatus, "active"), isNull(user.suspendedAt));

/**
 * Whether the user is an active author who isn't suspended, right now, or null when the user row is gone. API keys (M22)
 * and device uploads (M26) have no session, so they ask this on every call.
 */
export async function isActiveAuthor(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db.select({ active: sql<number>`${activeAuthor}` }).from(user).where(eq(user.id, userId)).get();
  return row ? Number(row.active) === 1 : null;
}

/** SQL that is true while the user in this column is an active, unsuspended author: whose courses are in the catalog. */
export function isActiveAuthorSql(userId: AnyColumn): SQL {
  return sql`exists (select 1 from ${user} where ${user.id} = ${userId} and ${activeAuthor})`;
}

/** SQL that is true while the user in this column is suspended (the boards leave them out). */
export function isSuspendedSql(userId: AnyColumn): SQL {
  return sql`exists (select 1 from ${user} where ${user.id} = ${userId} and ${user.suspendedAt} is not null)`;
}

/** Whether the user is suspended right now. Asked before every new session, whatever the sign-in method. */
export async function isSuspendedUser(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db.select({ suspendedAt: user.suspendedAt }).from(user).where(eq(user.id, userId)).get();
  return row !== undefined && row.suspendedAt !== null;
}

/** Whether this address belongs to a platform admin, who signs in with Google only (M28, decision 0068). */
export async function isAdminEmail(options: { db: Db; email: string }) {
  const { db, email } = options;
  const row = await db.select({ isAdmin: user.isAdmin }).from(user).where(eq(user.email, email.toLowerCase())).get();
  return row?.isAdmin === true;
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
  suspendedAt: user.suspendedAt,
  createdAt: user.createdAt,
};

interface AccountRow {
  id: string;
  email: string;
  emailVerified: boolean;
  authorStatus: "none" | "active" | "revoked";
  suspendedAt: Date | null;
  createdAt: Date;
}

function toAccount(row: AccountRow | undefined) {
  return row ? { ...row, createdAt: row.createdAt.getTime(), suspendedAt: row.suspendedAt?.getTime() ?? null } : null;
}

/** What the authors feature needs to know about an applicant (M27), or null when the account is gone. */
export async function findAccountById(options: UserRowOptions) {
  const { db, userId } = options;
  return toAccount(await db.select(accountFacts).from(user).where(eq(user.id, userId)).get());
}

/** The account with this email (Better Auth stores emails in lower case), or null. For the admin's lookup and grant only. */
export async function findAccountByEmail(options: { db: Db; email: string }) {
  const { db, email } = options;
  return toAccount(await db.select(accountFacts).from(user).where(eq(user.email, email.toLowerCase())).get());
}

const adminAccountColumns = {
  id: user.id,
  email: user.email,
  isAdmin: user.isAdmin,
  authorStatus: user.authorStatus,
  authorRevokedReason: user.authorRevokedReason,
  suspendedAt: user.suspendedAt,
  suspendedReason: user.suspendedReason,
  createdAt: user.createdAt,
};

interface AdminAccountRow extends Pick<AccountRow, "id" | "email" | "authorStatus" | "createdAt"> {
  isAdmin: boolean;
  authorRevokedReason: string | null;
  suspendedAt: Date | null;
  suspendedReason: string | null;
}

function toAdminAccount(row: AdminAccountRow) {
  return { ...row, createdAt: row.createdAt.getTime(), suspendedAt: row.suspendedAt?.getTime() ?? null };
}

/** An account as the admin's pages need it (M28). The email goes to the admin and nobody else. */
export type AdminAccount = ReturnType<typeof toAdminAccount>;

export async function findAdminAccount(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db.select(adminAccountColumns).from(user).where(eq(user.id, userId)).get();
  return row ? toAdminAccount(row) : null;
}

export interface AdminAccountQuery {
  db: Db;
  /** Part of the email, or "" for all. */
  search: string;
  /** Subqueries of user ids that match the search too: the names other features hold. */
  alsoIds: SQLWrapper[];
  /** `author` is anyone who was made one, revoked ones too. */
  filter?: "admin" | "author" | "suspended";
}

function matchesAccount(options: AdminAccountQuery) {
  const { search, alsoIds, filter } = options;
  const filters = { admin: eq(user.isAdmin, true), author: ne(user.authorStatus, "none"), suspended: isNotNull(user.suspendedAt) };
  return and(
    filter && filters[filter],
    search === "" ? undefined : or(sql`instr(${user.email}, lower(${search})) > 0`, ...alsoIds.map((ids) => inArray(user.id, ids))),
  );
}

/** The admin's list of accounts, newest first. */
export async function listAdminAccounts(options: AdminAccountQuery & { limit: number; offset: number }) {
  const { db, limit, offset } = options;
  const rows = await db.select(adminAccountColumns).from(user).where(matchesAccount(options)).orderBy(desc(user.createdAt), desc(user.id)).limit(limit).offset(offset).all();
  return rows.map(toAdminAccount);
}

export async function countAdminAccounts(options: AdminAccountQuery) {
  const { db } = options;
  const row = await db.select({ total: count() }).from(user).where(matchesAccount(options)).get();
  return Number(row?.total ?? 0);
}

/** The emails of these accounts by id, for the admin's audit log. A deleted account is missing. The ids are one JSON parameter. */
export async function listAccountEmails(options: { db: Db; userIds: string[] }) {
  const { db, userIds } = options;
  if (userIds.length === 0) return new Map<string, string>();
  const rows = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(inArray(user.id, sql`(select value from json_each(${JSON.stringify(userIds)}))`))
    .all();
  return new Map(rows.map((row) => [row.id, row.email]));
}

/** Counts for the admin's stats (M28). Authors are counted by status, suspended ones included. */
export async function countAccounts(db: Db) {
  const countIf = (condition: SQL) => sql<number>`coalesce(sum(${condition}), 0)`;
  const row = await db
    .select({
      total: count(),
      verified: countIf(eq(user.emailVerified, true)),
      admins: countIf(eq(user.isAdmin, true)),
      activeAuthors: countIf(eq(user.authorStatus, "active")),
      revokedAuthors: countIf(eq(user.authorStatus, "revoked")),
      suspended: countIf(isNotNull(user.suspendedAt)),
    })
    .from(user)
    .get();
  return {
    total: Number(row?.total ?? 0),
    verified: Number(row?.verified ?? 0),
    admins: Number(row?.admins ?? 0),
    activeAuthors: Number(row?.activeAuthors ?? 0),
    revokedAuthors: Number(row?.revokedAuthors ?? 0),
    suspended: Number(row?.suspended ?? 0),
  };
}

/** Why the user is no longer an author, for that user's own page (decision 0085), or null while they aren't revoked. */
export async function findAuthorRevocation(options: UserRowOptions) {
  const { db, userId } = options;
  const row = await db
    .select({ reason: user.authorRevokedReason })
    .from(user)
    .where(and(eq(user.id, userId), eq(user.authorStatus, "revoked")))
    .get();
  return row ?? null;
}

/** newAuthorRefusal's rule (authors.rules.ts) in SQL, so a change between the read and the batch is refused too. */
function mayBecomeAuthor(userId: string) {
  return and(eq(user.id, userId), eq(user.authorStatus, "none"), eq(user.emailVerified, true), isNull(user.suspendedAt));
}

/** Makes the account an author. Zero rows (the caller guards) unless it is verified, not suspended and was never an author. */
export function activateAuthorStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.update(user).set({ authorStatus: "active" }).where(mayBecomeAuthor(userId));
}

/**
 * Changes nothing, but counts one row only while the account may still become an author: a guard inside the batch that
 * writes a new application, so a grant or a suspension made at the same moment leaves no waiting request.
 */
export function confirmMayBecomeAuthorStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.update(user).set({ authorStatus: sql`${user.authorStatus}` }).where(mayBecomeAuthor(userId));
}

/**
 * Changes nothing, but counts one row only while the user is an active, unsuspended author: a guard inside the batch that
 * saves a device upload (M26), which can start minutes before it commits.
 */
export function confirmActiveAuthorStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.update(user).set({ authorStatus: sql`${user.authorStatus}` }).where(and(eq(user.id, userId), activeAuthor));
}

export interface SuspendUserOptions extends UserRowOptions {
  reason: string;
  /** The admin, from the session. */
  suspendedBy: string;
  now: number;
}

/** Suspends the account. Zero rows (the caller guards) for an admin's account and one that is suspended already. */
export function suspendUserStatement(options: SuspendUserOptions) {
  const { db, userId, reason, suspendedBy, now } = options;
  return db
    .update(user)
    .set({ suspendedAt: new Date(now), suspendedReason: reason, suspendedBy })
    .where(and(eq(user.id, userId), eq(user.isAdmin, false), isNull(user.suspendedAt)));
}

/** Lifts a suspension. Zero rows when there is none. */
export function unsuspendUserStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db
    .update(user)
    .set({ suspendedAt: null, suspendedReason: null, suspendedBy: null })
    .where(and(eq(user.id, userId), isNotNull(user.suspendedAt)));
}

/** Signs the user out everywhere. */
export function deleteUserSessionsStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.delete(session).where(eq(session.userId, userId));
}

/** active -> revoked. Zero rows for any other status and for an admin's account. Their courses stay as they are. */
export function revokeAuthorStatement(options: UserRowOptions & { reason: string }) {
  const { db, userId, reason } = options;
  return db
    .update(user)
    .set({ authorStatus: "revoked", authorRevokedReason: reason })
    .where(and(eq(user.id, userId), eq(user.isAdmin, false), eq(user.authorStatus, "active")));
}

/** revoked -> active. Zero rows for any other status. */
export function restoreAuthorStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db.update(user).set({ authorStatus: "active", authorRevokedReason: null }).where(and(eq(user.id, userId), eq(user.authorStatus, "revoked")));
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

/** The address's account while its email is unverified, or null. */
export async function findUnverifiedAccount(options: { db: Db; email: string }) {
  const { db, email } = options;
  const row = await db
    .select({ userId: user.id, email: user.email })
    .from(user)
    .where(and(eq(user.email, email.toLowerCase()), eq(user.emailVerified, false)))
    .get();
  return row ?? null;
}

export interface ListUnverifiedAccountsOptions {
  db: Db;
  createdUntil: number;
  /** The last id of the page before, or "". */
  afterId: string;
  limit: number;
}

/** Unverified accounts made up to `createdUntil`, by id. Includes the ones the removal refuses, so they can be counted. */
export function listUnverifiedAccounts(options: ListUnverifiedAccountsOptions) {
  const { db, createdUntil, afterId, limit } = options;
  return db
    .select({ userId: user.id, email: user.email })
    .from(user)
    .where(and(eq(user.emailVerified, false), lte(user.createdAt, new Date(createdUntil)), gt(user.id, afterId)))
    .orderBy(asc(user.id))
    .limit(limit)
    .all();
}

/**
 * Deletes an account nobody verified (decision 0091). Zero rows (the caller guards) once it is verified, and always for an
 * admin, a suspended account (deleting it would lift the suspension) and anyone who was made an author.
 */
export function deleteUnverifiedUserStatement(options: UserRowOptions) {
  const { db, userId } = options;
  return db
    .delete(user)
    .where(and(eq(user.id, userId), eq(user.emailVerified, false), eq(user.isAdmin, false), isNull(user.suspendedAt), eq(user.authorStatus, "none")));
}

export interface ChooseLinkStepsOptions extends UserRowOptions {
  token: string;
  now: number;
  expiresAt: number;
}

/**
 * The writes of a "choose your password" link (decision 0092): a row like Better Auth's password reset token. The guard lets
 * nothing through once the account is verified, or for an admin, who signs in with Google only. The account's age starts
 * again, so the daily cleanup doesn't delete it while its newest link still works.
 */
export function chooseLinkSteps(options: ChooseLinkStepsOptions): BatchStep[] {
  const { db, userId, token, now, expiresAt } = options;
  const at = new Date(now);
  return [
    {
      statement: db.update(user).set({ createdAt: at }).where(and(eq(user.id, userId), eq(user.emailVerified, false), eq(user.isAdmin, false))),
      expectRows: 1,
    },
    {
      statement: db.insert(verification).values({
        id: crypto.randomUUID(),
        identifier: `reset-password:${token}`,
        value: userId,
        expiresAt: new Date(expiresAt),
        createdAt: at,
        updatedAt: at,
      }),
    },
  ];
}

/**
 * Marks the account verified after its password was saved with an emailed link. The guard stops it when the account is gone.
 * Ends its other links, and leaves the password as its only login; Google can be linked after it.
 */
export function verifyByPasswordSteps(options: UserRowOptions & { now: number }): BatchStep[] {
  const { db, userId, now } = options;
  return [
    { statement: db.update(user).set({ emailVerified: true, updatedAt: new Date(now) }).where(eq(user.id, userId)), expectRows: 1 },
    { statement: deleteUserVerificationsStatement({ db, userId }) },
    { statement: db.delete(account).where(and(eq(account.userId, userId), ne(account.providerId, "credential"))) },
  ];
}

/**
 * The user's open password links, reset and "choose your password": the user id is the value (identifier
 * `reset-password:<token>`). A saved password ends them all. Account deletion removes them in its batch, so no row keeps the
 * id until the daily job.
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

/** Tokens of password links past their expiry. */
export function deleteExpiredVerificationsStatement(options: ExpiredRowsOptions) {
  const { db, now } = options;
  return db.delete(verification).where(lte(verification.expiresAt, new Date(now)));
}

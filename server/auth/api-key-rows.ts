import { and, asc, count, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { apikey, user } from "#server/db/schema/auth";
import type { Db } from "#server/utils/db";
import { API_KEY_END_EMAIL_DAYS } from "#shared/api-keys";
import { API_KEY_CONFIG_ID } from "./api-key-config";

// The apikey rows the app reads and deletes itself (M22, decision 0058). Like account-rows.ts, this is the only app
// code besides Better Auth that touches the table, so features never import the auth schema. Every read and delete for a
// person is scoped by the key's owner (reference_id = the session's user id): another user's key id is simply not found.
// The one read over all owners is the api-keys:end-emails job's (listKeysDueForEndEmail, decision 0075), with its update;
// no route or procedure may call them. Keys are created and verified by the plugin (auth.api.createApiKey,
// auth.api.verifyApiKey), never here.

const DAY_MS = 24 * 60 * 60 * 1000;

export interface OwnerKeysOptions {
  db: Db;
  userId: string;
}

/** The owner's keys, oldest first. Never selects the hash. */
export function listApiKeyRows(options: OwnerKeysOptions) {
  const { db, userId } = options;
  return db
    .select({
      id: apikey.id,
      name: apikey.name,
      start: apikey.start,
      permissions: apikey.permissions,
      createdAt: apikey.createdAt,
      expiresAt: apikey.expiresAt,
      lastRequest: apikey.lastRequest,
    })
    .from(apikey)
    .where(and(eq(apikey.referenceId, userId), eq(apikey.configId, API_KEY_CONFIG_ID)))
    .orderBy(asc(apikey.createdAt), asc(apikey.id))
    .all();
}

export type ApiKeyRow = Awaited<ReturnType<typeof listApiKeyRows>>[number];

/** How many of the owner's keys have not expired at `now`. */
export async function countActiveApiKeys(options: OwnerKeysOptions & { now: number }) {
  const { db, userId, now } = options;
  const row = await db
    .select({ total: count() })
    .from(apikey)
    .where(and(eq(apikey.referenceId, userId), eq(apikey.configId, API_KEY_CONFIG_ID), gt(apikey.expiresAt, new Date(now))))
    .get();
  return row?.total ?? 0;
}

/** One of the owner's keys, for revoke: its scopes for the audit row, or undefined when it isn't theirs or is gone. */
export function findOwnApiKey(options: OwnerKeysOptions & { keyId: string }) {
  const { db, userId, keyId } = options;
  return db
    .select({ id: apikey.id, permissions: apikey.permissions, expiresAt: apikey.expiresAt })
    .from(apikey)
    .where(and(eq(apikey.id, keyId), eq(apikey.referenceId, userId)))
    .get();
}

/** Deletes one of the owner's keys (revoke). Changes no row for another user's key. */
export function deleteOwnApiKeyStatement(options: OwnerKeysOptions & { keyId: string }) {
  const { db, userId, keyId } = options;
  return db.delete(apikey).where(and(eq(apikey.id, keyId), eq(apikey.referenceId, userId)));
}

export interface DueForEndEmailOptions {
  db: Db;
  now: number;
  limit: number;
}

/**
 * For the job only: keys of every owner whose "ends soon" email is due and not made yet, soonest end first, each with
 * its own owner's address. The whole time rule is here: the key has not ended, it ends within API_KEY_END_EMAIL_DAYS, and
 * it was made to last longer than that (a day of slack, so a 7-day key never counts). A key whose owner can't use it
 * now (not an active author, suspended) or has no verified email is left out, not marked. Never selects the hash or `start`.
 */
export function listKeysDueForEndEmail(options: DueForEndEmailOptions) {
  const { db, now, limit } = options;
  const noticeMs = API_KEY_END_EMAIL_DAYS * DAY_MS;
  return db
    .select({ id: apikey.id, name: apikey.name, expiresAt: apikey.expiresAt, ownerEmail: user.email })
    .from(apikey)
    .innerJoin(user, eq(user.id, apikey.referenceId))
    .where(and(
      eq(apikey.configId, API_KEY_CONFIG_ID),
      eq(apikey.enabled, true),
      isNull(apikey.endEmailAt),
      gt(apikey.expiresAt, new Date(now)),
      lte(apikey.expiresAt, new Date(now + noticeMs)),
      gt(sql`${apikey.expiresAt} - ${apikey.createdAt}`, noticeMs + DAY_MS),
      eq(user.authorStatus, "active"),
      isNull(user.suspendedAt),
      eq(user.emailVerified, true),
    ))
    .orderBy(asc(apikey.expiresAt), asc(apikey.id))
    .limit(limit)
    .all();
}

export type KeyDueForEndEmail = Awaited<ReturnType<typeof listKeysDueForEndEmail>>[number];

/** Marks a key's email as made. Changes no row when another run marked it, or the key ended or was revoked. */
export function markEndEmailMadeStatement(options: { db: Db; keyId: string; now: number }) {
  const { db, keyId, now } = options;
  return db
    .update(apikey)
    .set({ endEmailAt: new Date(now) })
    .where(and(eq(apikey.id, keyId), isNull(apikey.endEmailAt), gt(apikey.expiresAt, new Date(now))));
}

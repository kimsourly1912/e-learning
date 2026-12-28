import { and, asc, count, eq, gt } from "drizzle-orm";
import { apikey } from "#server/db/schema/auth";
import type { Db } from "#server/utils/db";
import { API_KEY_CONFIG_ID } from "./api-key-config";

// The apikey rows the app reads and deletes itself (M22, decision 0058). Like account-rows.ts, this is the only app
// code besides Better Auth that touches the table, so features never import the auth schema. Every read and delete for a
// person is scoped by the key's owner (reference_id = the session's user id): another user's key id is simply not found.
// Keys are created and verified by the plugin (auth.api.createApiKey,
// auth.api.verifyApiKey), never here.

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

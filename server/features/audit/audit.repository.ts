import { and, count, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import { auditEvents } from "#server/db/schema/audit";
import type { Db } from "#server/utils/db";

export interface InsertAuditEventOptions {
  db: Db;
  id: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  metadataJson: string;
  requestId: string | null;
  now: number;
}

export function insertAuditEventStatement(options: InsertAuditEventOptions) {
  const { db, id, actorId, action, targetType, targetId, metadataJson, requestId, now } = options;
  return db.insert(auditEvents).values({ id, actorId, action, targetType, targetId, metadataJson, requestId, createdAt: now });
}

export function listAuditEventsForTarget(options: { db: Db; targetId: string }) {
  const { db, targetId } = options;
  return db.select().from(auditEvents).where(eq(auditEvents.targetId, targetId)).orderBy(auditEvents.createdAt).all();
}

export interface AuditFilters {
  action?: string;
  actorId?: string;
  targetType?: string;
  targetId?: string;
  /** From this instant, up to but not including `before`. */
  since?: number;
  before?: number;
}

function matches(filters: AuditFilters) {
  const { action, actorId, targetType, targetId, since, before } = filters;
  return and(
    action === undefined ? undefined : eq(auditEvents.action, action),
    actorId === undefined ? undefined : eq(auditEvents.actorId, actorId),
    targetType === undefined ? undefined : eq(auditEvents.targetType, targetType),
    targetId === undefined ? undefined : eq(auditEvents.targetId, targetId),
    since === undefined ? undefined : gte(auditEvents.createdAt, since),
    before === undefined ? undefined : lt(auditEvents.createdAt, before),
  );
}

/** Newest first. The metadata is not read: the admin's view never shows it. */
export function listAuditEvents(options: { db: Db; filters: AuditFilters; limit: number; offset: number }) {
  const { db, filters, limit, offset } = options;
  return db
    .select({
      id: auditEvents.id,
      createdAt: auditEvents.createdAt,
      action: auditEvents.action,
      actorId: auditEvents.actorId,
      targetType: auditEvents.targetType,
      targetId: auditEvents.targetId,
    })
    .from(auditEvents)
    .where(matches(filters))
    .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
    .limit(limit)
    .offset(offset)
    .all();
}

export async function countAuditEvents(options: { db: Db; filters: AuditFilters }) {
  const { db, filters } = options;
  const row = await db.select({ total: count() }).from(auditEvents).where(matches(filters)).get();
  return Number(row?.total ?? 0);
}

/** What a deleted user's id becomes inside older audit rows. */
export const DELETED_USER = "deleted-user";

/**
 * Removes a deleted user's id from older audit rows (account deletion, M13): as the actor it becomes null, as the
 * target or inside the metadata (for example a report's reportedUserId) it becomes "deleted-user". The event itself
 * stays. Ids are UUIDs, so replacing the text can't touch anything else, and the JSON stays valid.
 */
export function forgetUserStatement(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db
    .update(auditEvents)
    .set({
      actorId: sql`case when ${auditEvents.actorId} = ${userId} then null else ${auditEvents.actorId} end`,
      targetId: sql`case when ${auditEvents.targetId} = ${userId} then ${DELETED_USER} else ${auditEvents.targetId} end`,
      metadataJson: sql`replace(${auditEvents.metadataJson}, ${userId}, ${DELETED_USER})`,
    })
    .where(or(eq(auditEvents.actorId, userId), eq(auditEvents.targetId, userId), sql`instr(${auditEvents.metadataJson}, ${userId}) > 0`));
}

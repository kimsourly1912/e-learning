import { eq } from "drizzle-orm";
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

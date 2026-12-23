import type { AuditAction, AuditTargetType } from "#shared/audit";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { forgetUserStatement, insertAuditEventStatement } from "./audit.repository";

/**
 * Ids, codes, counts and flags only. Never names, emails or free text a person typed:
 * audit rows outlive account deletion, so they must hold no personal data.
 */
export type AuditMetadata = Record<string, string | number | boolean | null>;

export interface AuditEventOptions {
  db: Db;
  /** The user who acted, from the session. Null for system jobs. */
  actorId: string | null;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  metadata?: AuditMetadata;
  requestId?: string | null;
  now: number;
}

/** The insert for one audit event. Put it in the same runBatch as the action it records. */
export function auditEventStatement(options: AuditEventOptions) {
  const { db, actorId, action, targetType, targetId, metadata = {}, requestId = null, now } = options;
  return insertAuditEventStatement({
    db,
    id: newId(),
    actorId,
    action,
    targetType,
    targetId,
    metadataJson: JSON.stringify(metadata),
    requestId,
    now,
  });
}

/** The statement that takes a deleted user's id out of older audit rows. Put it in the deletion's batch. */
export function forgetUserInAuditStatement(options: { db: Db; userId: string }) {
  return forgetUserStatement(options);
}

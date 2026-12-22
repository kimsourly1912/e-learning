// The nightly backup (plan M14, decisions 0008 and 0038): dump D1, compress and encrypt it, store it in the backup
// bucket, then delete backups older than 30 days. The delete runs even when the backup failed, so a deleted account is
// gone from every backup within 30 days as the privacy policy says (owner's decision, Dec 12, 2026); the failure is
// logged and the run ends in an error, so it shows as failed in the Worker's logs.
import { encryptBackup, importPublicKey } from "./backup-crypto.ts";
import { dumpDatabase } from "./sql-dump.ts";
import type { BackupBucket, BackupDb } from "./backup.types.ts";

export const BACKUP_PREFIX = "d1/";
export const RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Runs start a few seconds apart from night to night. Without slack, a backup 30 days old by the calendar could be a
 * few seconds short of 30 × 24 hours and stay a 31st day.
 */
const RETENTION_SLACK_MS = 60 * 60 * 1000;

/** The object key for a backup started at `now`: d1/2026-12-12T20-00-05Z.sql.gz.enc (sorts by time). */
export function backupKey(now: number) {
  const stamp = new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "-");
  return `${BACKUP_PREFIX}${stamp}.sql.gz.enc`;
}

interface PruneOptions {
  bucket: BackupBucket;
  now: number;
}

/** Deletes every backup uploaded 30 days ago or earlier. Returns how many it deleted. */
export async function pruneBackups(options: PruneOptions) {
  const { bucket, now } = options;
  const cutoff = now - RETENTION_DAYS * DAY_MS + RETENTION_SLACK_MS;
  // List everything first, then delete, so deleting never moves the list under its cursor. R2 deletes up to 1,000 keys
  // a call.
  const old: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: BACKUP_PREFIX, cursor, limit: 1000 });
    for (const object of page.objects) if (object.uploaded.getTime() <= cutoff) old.push(object.key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  for (let start = 0; start < old.length; start += 1000) await bucket.delete(old.slice(start, start + 1000));
  return old.length;
}

export interface RunBackupOptions {
  db: BackupDb;
  bucket: BackupBucket;
  /** The owner's RSA public key, PEM (the BACKUP_PUBLIC_KEY var). */
  publicKeyPem: string;
  now: number;
  log?: (fields: Record<string, unknown>) => void;
}

function defaultLog(fields: Record<string, unknown>) {
  const line = JSON.stringify(fields);
  if (fields.level === "error") console.error(line);
  else console.log(line);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** One nightly run. Throws if the backup or the clean-up failed, after doing as much of both as it could. */
export async function runBackup(options: RunBackupOptions) {
  const { db, bucket, publicKeyPem, now, log = defaultLog } = options;
  let failure: unknown;
  try {
    const publicKey = await importPublicKey(publicKeyPem);
    const dump = await dumpDatabase(db);
    const sql = new TextEncoder().encode(`${dump.statements.join("\n")}\n`);
    const file = await encryptBackup({ plain: sql, publicKey });
    const key = backupKey(now);
    await bucket.put(key, file, {
      httpMetadata: { contentType: "application/octet-stream" },
      customMetadata: { format: "1", tables: String(dump.tables), rows: String(dump.rows) },
    });
    log({ level: "info", event: "backup.stored", key, tables: dump.tables, rows: dump.rows, bytes: file.length });
  } catch (error) {
    failure = error;
    log({ level: "error", event: "backup.failed", error: errorMessage(error) });
  }

  try {
    const deleted = await pruneBackups({ bucket, now });
    log({ level: "info", event: "backup.pruned", deleted });
  } catch (error) {
    log({ level: "error", event: "backup.prune_failed", error: errorMessage(error) });
    failure ??= error;
  }

  if (failure) throw failure instanceof Error ? failure : new Error(errorMessage(failure));
}

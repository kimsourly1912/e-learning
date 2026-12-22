import { beforeAll, describe, expect, it } from "vitest";
import { backupKey, pruneBackups, runBackup } from "#server/backup/backup";
import { decryptBackup, importPrivateKey } from "#server/backup/backup-crypto";
import { createBackupKeyPair } from "#server/backup/tests/keys";
import type { BackupBucket, BackupDb, BackupObject } from "#server/backup/backup.types";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 12, 20, 0, 5);

function fakeBucket(objects: BackupObject[] = []) {
  const stored = new Map<string, { value: Uint8Array; uploaded: Date; customMetadata?: Record<string, string> }>();
  for (const object of objects) stored.set(object.key, { value: new Uint8Array(), uploaded: object.uploaded });
  const bucket: BackupBucket = {
    async put(key, value, options) {
      stored.set(key, { value: new Uint8Array(value), uploaded: new Date(NOW), customMetadata: options?.customMetadata });
    },
    async list(options) {
      // Two objects a page, to walk the cursor. Like R2's, the cursor marks a key, so deletes between pages skip nothing.
      const after = options.cursor ?? "";
      const all = [...stored.entries()]
        .filter(([key]) => key.startsWith(options.prefix) && key > after)
        .sort(([a], [b]) => a.localeCompare(b));
      const objects = all.slice(0, 2).map(([key, entry]) => ({ key, uploaded: entry.uploaded }));
      return all.length > 2 ? { objects, truncated: true, cursor: objects.at(-1)!.key } : { objects, truncated: false };
    },
    async delete(keys) {
      for (const key of keys) stored.delete(key);
    },
  };
  return { bucket, stored };
}

/** A database with one table: what dumpDatabase reads. */
function fakeDb(rows: Record<string, unknown>[]): BackupDb {
  const schema = [{ type: "table", name: "notes", tbl_name: "notes", sql: 'CREATE TABLE "notes" ("id" integer primary key, "body" text)' }];
  const statement = (sql: string) => ({
    async all<T>() {
      if (sql.startsWith("SELECT type")) return { results: schema as T[] };
      if (sql.startsWith("PRAGMA table_info")) return { results: [{ name: "id" }, { name: "body" }] as T[] };
      if (sql.startsWith("PRAGMA foreign_key_list")) return { results: [] as T[] };
      return { results: rows as T[] };
    },
  });
  return {
    prepare: statement,
    async batch<T>(statements: { all<U>(): Promise<{ results: U[] }> }[]) {
      return Promise.all(statements.map((item) => item.all<T>()));
    },
  };
}

const failingDb: BackupDb = {
  prepare: () => ({ all: () => Promise.reject(new Error("D1 is down")) }),
  batch: () => Promise.reject(new Error("D1 is down")),
};

let keys: Awaited<ReturnType<typeof createBackupKeyPair>>;
beforeAll(async () => {
  keys = await createBackupKeyPair();
});

describe("backupKey", () => {
  it("names the backup by its UTC start time, so keys sort by time", () => {
    expect(backupKey(NOW)).toBe("d1/2026-12-12T20-00-05Z.sql.gz.enc");
  });
});

describe("pruneBackups", () => {
  it("deletes backups 30 days old or older and keeps newer ones, across pages", async () => {
    const { bucket, stored } = fakeBucket([
      { key: "d1/a", uploaded: new Date(NOW - 45 * DAY) },
      { key: "d1/b", uploaded: new Date(NOW - 30 * DAY - 1000) },
      // Last month's run started a few seconds later than tonight's: still 30 days by the calendar, so it goes.
      { key: "d1/c", uploaded: new Date(NOW - 30 * DAY + 20_000) },
      { key: "d1/d", uploaded: new Date(NOW - 29 * DAY) },
      { key: "d1/e", uploaded: new Date(NOW - DAY) },
      { key: "other/old", uploaded: new Date(NOW - 90 * DAY) },
    ]);
    expect(await pruneBackups({ bucket, now: NOW })).toBe(3);
    expect([...stored.keys()].sort()).toEqual(["d1/d", "d1/e", "other/old"]);
  });
});

describe("runBackup", () => {
  it("stores an encrypted dump that the private key opens, and prunes", async () => {
    const { bucket, stored } = fakeBucket([{ key: "d1/old", uploaded: new Date(NOW - 31 * DAY) }]);
    const logs: Record<string, unknown>[] = [];
    await runBackup({
      db: fakeDb([{ id: 1, body: "Sokha's note" }]),
      bucket,
      publicKeyPem: keys.publicKeyPem,
      now: NOW,
      log: (fields) => logs.push(fields),
    });

    expect([...stored.keys()]).toEqual([backupKey(NOW)]);
    const entry = stored.get(backupKey(NOW))!;
    expect(entry.customMetadata).toEqual({ format: "1", tables: "1", rows: "1" });
    const sql = new TextDecoder().decode(await decryptBackup({
      input: entry.value,
      privateKey: await importPrivateKey(keys.privateKeyPem),
    }));
    expect(sql).toContain(`INSERT INTO "notes" ("id", "body") VALUES (1, 'Sokha''s note');`);
    expect(logs.map((fields) => fields.event)).toEqual(["backup.stored", "backup.pruned"]);
  });

  it("still deletes old backups when the backup fails, logs it as an error and fails the run", async () => {
    const { bucket, stored } = fakeBucket([
      { key: "d1/old", uploaded: new Date(NOW - 31 * DAY) },
      { key: "d1/recent", uploaded: new Date(NOW - 2 * DAY) },
    ]);
    const logs: Record<string, unknown>[] = [];
    await expect(
      runBackup({ db: failingDb, bucket, publicKeyPem: keys.publicKeyPem, now: NOW, log: (fields) => logs.push(fields) }),
    ).rejects.toThrow("D1 is down");
    expect([...stored.keys()]).toEqual(["d1/recent"]);
    expect(logs).toEqual([
      { level: "error", event: "backup.failed", error: "D1 is down" },
      { level: "info", event: "backup.pruned", deleted: 1 },
    ]);
  });

  it("stores nothing without a valid public key", async () => {
    const { bucket, stored } = fakeBucket();
    await expect(
      runBackup({ db: fakeDb([]), bucket, publicKeyPem: "REPLACE_WITH_BACKUP_PUBLIC_KEY_PEM", now: NOW, log: () => {} }),
    ).rejects.toThrow("Expected a PEM");
    expect(stored.size).toBe(0);
  });
});

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apikey, user } from "#server/db/schema/auth";
import { outboxMessages } from "#server/db/schema/outbox";
import { sendApiKeyEndEmails } from "#server/features/api-keys";
import { createTestAuth } from "#server/testing/auth";
import { createLocalD1Db } from "#server/testing/d1";
import { migrationFiles } from "#server/testing/db";
import type { Db } from "#server/utils/db";

// Migration 0018 (M22, decision 0058) on local D1: the plugin's apikey table with our checks, and the plugin's own
// create and verify (a guarded increment of the per-key count) running on the Worker's driver. Migration 0023 (decision
// 0075) adds one column of ours, end_email_at, which the plugin must work beside and never change.

let db: Db;
let d1: Awaited<ReturnType<typeof createLocalD1Db>>["d1"];
let dispose: () => Promise<void>;

const NOW = Date.UTC(2026, 11, 19);

beforeAll(async () => {
  ({ db, d1, dispose } = await createLocalD1Db());
  await db.insert(user).values({ id: "author", name: "a", email: "a@example.com", authorStatus: "active", emailVerified: true, createdAt: new Date(NOW), updatedAt: new Date(NOW) });
}, 60_000);

afterAll(async () => {
  await dispose();
});

function insertRow(values: Record<string, string | number | null>) {
  const base: Record<string, string | number | null> = {
    id: crypto.randomUUID(),
    config_id: "course-import",
    reference_id: "author",
    key: crypto.randomUUID(),
    expires_at: NOW + 1000,
    created_at: NOW,
    updated_at: NOW,
    permissions: '{"course":["import"]}',
  };
  const row = { ...base, ...values };
  const columns = Object.keys(row);
  return d1.prepare(`INSERT INTO apikey (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).bind(...Object.values(row)).run();
}

async function refused(values: Record<string, string | number | null>) {
  try {
    await insertRow(values);
    return "";
  } catch (error) {
    return String(error);
  }
}

describe("migration 0018: the apikey table on D1", () => {
  it("has the plugin's columns in snake_case, the unique hash index and the owner index", async () => {
    const columns = await d1.prepare("SELECT name FROM pragma_table_info('apikey')").all<{ name: string }>();
    expect(columns.results.map((column: { name: string }) => column.name)).toEqual([
      "id", "config_id", "name", "start", "reference_id", "prefix", "key", "refill_interval", "refill_amount",
      "last_refill_at", "enabled", "rate_limit_enabled", "rate_limit_time_window", "rate_limit_max", "request_count",
      "remaining", "last_request", "expires_at", "created_at", "updated_at", "permissions", "metadata", "end_email_at",
    ]);
    const indexes = await d1.prepare("SELECT name, \"unique\" AS isUnique FROM pragma_index_list('apikey') WHERE origin = 'c'").all<{ name: string; isUnique: number }>();
    expect(indexes.results.map((index: { name: string; isUnique: number }) => [index.name, index.isUnique]).sort()).toEqual([["apikey_key_unique", 1], ["apikey_reference_id_idx", 0]]);
  });

  it("refuses a key without an expiry, permissions that aren't JSON, a second row with the same hash and an unknown owner", async () => {
    expect(await refused({ expires_at: null })).toMatch(/CHECK constraint failed/);
    expect(await refused({ permissions: "{course:" })).toMatch(/CHECK constraint failed/);
    await insertRow({ key: "same-hash" });
    expect(await refused({ key: "same-hash" })).toMatch(/UNIQUE constraint failed/);
    expect(await refused({ reference_id: "nobody" })).toMatch(/FOREIGN KEY constraint failed/);
    expect(await refused({ permissions: null })).toBe("");
  });

  it("goes with its user (on delete cascade)", async () => {
    await db.insert(user).values({ id: "gone", name: "g", email: "g@example.com", createdAt: new Date(NOW), updatedAt: new Date(NOW) });
    await insertRow({ reference_id: "gone" });
    await d1.prepare("DELETE FROM user WHERE id = 'gone'").run();
    const left = await d1.prepare("SELECT count(*) AS n FROM apikey WHERE reference_id = 'gone'").first<{ n: number }>();
    expect(left?.n).toBe(0);
  });

  it("the plugin creates a key and counts its calls on D1", async () => {
    const auth = createTestAuth({ db });
    const created = await auth.api.createApiKey({
      body: { configId: "course-import", userId: "author", name: "agent", expiresIn: 7 * 86400, permissions: { course: ["import"] } },
    });
    for (let call = 0; call < 2; call += 1) {
      const result = await auth.api.verifyApiKey({ body: { key: created.key, configId: "course-import", permissions: { course: ["import"] } } });
      expect(result.valid).toBe(true);
    }
    const row = await d1.prepare("SELECT key, request_count AS count FROM apikey WHERE id = ?").bind(created.id).first<{ key: string; count: number }>();
    expect(row?.count).toBe(2);
    expect(row?.key).not.toBe(created.key);
    expect(await db.select({ id: apikey.id }).from(apikey).all()).toContainEqual({ id: created.id });
  });
});

describe("migration 0023: end_email_at on D1", () => {
  it("keeps existing rows and leaves them null", async () => {
    // Back to the table as 0022 left it, with a key in it, then the migration again.
    await d1.prepare("ALTER TABLE apikey DROP COLUMN end_email_at").run();
    await insertRow({ id: "old-key" });
    const migration = readFileSync(migrationFiles().find((file) => basename(file).startsWith("0023_"))!, "utf8");
    await d1.prepare(migration).run();
    const row = await d1.prepare("SELECT reference_id AS owner, end_email_at AS at FROM apikey WHERE id = 'old-key'").first<{ owner: string; at: number | null }>();
    expect(row).toEqual({ owner: "author", at: null });
  });

  it("the job marks a key once, and the plugin still counts its calls without clearing the mark", async () => {
    const auth = createTestAuth({ db });
    const verify = (key: string) => auth.api.verifyApiKey({ body: { key, configId: "course-import", permissions: { course: ["import"] } } });
    const created = await auth.api.createApiKey({
      body: { configId: "course-import", userId: "author", name: "agent", expiresIn: 30 * 86400, permissions: { course: ["import"] } },
    });
    const later = Date.now() + 24 * 86_400_000;
    expect((await verify(created.key)).valid).toBe(true);
    expect(await sendApiKeyEndEmails({ db, siteOrigin: "https://learn.example", now: later })).toEqual({ made: 1, skipped: 0 });
    expect(await sendApiKeyEndEmails({ db, siteOrigin: "https://learn.example", now: later })).toEqual({ made: 0, skipped: 0 });
    expect((await verify(created.key)).valid).toBe(true);
    const row = await db.select({ at: apikey.endEmailAt, calls: apikey.requestCount }).from(apikey).where(eq(apikey.id, created.id)).get();
    expect(row).toEqual({ at: new Date(later), calls: 2 });
    expect(await db.select({ kind: outboxMessages.kind }).from(outboxMessages).all()).toEqual([{ kind: "email" }]);
  });
});

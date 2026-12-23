import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "#server/testing/db";

// The database is the last guard (M27, decision 0067): these hold even if a service had a bug. Raw SQL on purpose.

type Values = Record<string, string | number | null>;

const NOW = 1_797_900_000_000;
let client: Client;

interface InsertOptions {
  table: string;
  row: Values;
}

function insert(options: InsertOptions) {
  const { table, row } = options;
  const columns = Object.keys(row);
  return client.execute({ sql: `insert into ${table} (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`, args: Object.values(row) });
}

interface InsertUserOptions {
  id: string;
  values?: Values;
}

function insertUser(options: InsertUserOptions) {
  const { id, values = {} } = options;
  return insert({
    table: "user",
    row: { id, name: id, email: `${id}@example.com`, email_verified: 1, created_at: NOW, updated_at: NOW, ...values },
  });
}

function insertApplication(values: Values = {}) {
  return insert({
    table: "author_applications",
    row: { id: "a1", user_id: "u1", public_name: "Dara Sok", teaches: "SQL", created_at: NOW, updated_at: NOW, ...values },
  });
}

function insertProfile(values: Values = {}) {
  return insert({ table: "author_profiles", row: { user_id: "u1", public_name: "Dara Sok", updated_at: NOW, ...values } });
}

const DECIDED: Values = { decided_by: "admin", decided_at: NOW };

beforeEach(async () => {
  ({ client } = await createTestDb());
  await insertUser({ id: "u1" });
});

describe("user flags", () => {
  it("start as not admin, not an author and not suspended", async () => {
    const { rows } = await client.execute("select is_admin, author_status, suspended_at from user");
    expect(rows[0]).toMatchObject({ is_admin: 0, author_status: "none", suspended_at: null });
  });

  it.each<[string, Values]>([
    ["user_is_admin", { is_admin: 2 }],
    ["user_author_status", { author_status: "admin" }],
    ["user_suspension", { suspended_at: NOW }],
    ["user_suspension", { suspended_by: "admin" }],
    ["user_suspension", { suspended_reason: "spam" }],
    ["user_author_revoked_reason", { author_status: "active", author_revoked_reason: "spam" }],
    ["user_author_revoked_reason", { author_status: "revoked", author_revoked_reason: " " }],
    ["user_author_revoked_reason", { author_status: "revoked", author_revoked_reason: "x".repeat(501) }],
  ])("%s refuses %o", async (constraint, values) => {
    await expect(insertUser({ id: "u2", values })).rejects.toThrow(constraint);
  });

  it("a revoked author may have a reason, or none (revoked before M28)", async () => {
    await insertUser({ id: "u2", values: { author_status: "revoked", author_revoked_reason: "x".repeat(500) } });
    await insertUser({ id: "u3", values: { author_status: "revoked" } });
  });

  it("a suspension needs a time and an admin, the reason may come later", async () => {
    await insertUser({ id: "u2", values: { suspended_at: NOW, suspended_by: "admin" } });
  });
});

describe("author_applications", () => {
  it.each<[string, Values]>([
    ["author_applications_status", { status: "open" }],
    ["author_applications_public_name", { public_name: " A " }],
    ["author_applications_public_name", { public_name: "A".repeat(51) }],
    ["author_applications_teaches", { teaches: " " }],
    ["author_applications_teaches", { teaches: "A".repeat(501) }],
    ["author_applications_sample_url", { sample_url: "http://example.com" }],
    ["author_applications_sample_url", { sample_url: `https://${"a".repeat(300)}` }],
    ["author_applications_version", { version: 0 }],
    // Decided fields match the status.
    ["author_applications_decided", { status: "approved" }],
    ["author_applications_decided", { status: "approved", decided_at: NOW }],
    ["author_applications_decided", { status: "pending", ...DECIDED }],
    ["author_applications_decided", { status: "withdrawn", ...DECIDED }],
    ["author_applications_decided", { status: "pending", decision_reason: "No" }],
    ["author_applications_decided", { status: "pending", decided_by: "admin" }],
    // A rejection says why.
    ["author_applications_rejected_reason", { status: "rejected", ...DECIDED }],
    ["author_applications_rejected_reason", { status: "rejected", ...DECIDED, decision_reason: "  " }],
    ["author_applications_rejected_reason", { status: "rejected", ...DECIDED, decision_reason: "A".repeat(501) }],
  ])("%s refuses %o", async (constraint, values) => {
    await expect(insertApplication(values)).rejects.toThrow(constraint);
  });

  it("allows one pending request per user, and any number of closed ones", async () => {
    await insertApplication({ id: "a1", status: "rejected", ...DECIDED, decision_reason: "Too short" });
    await insertApplication({ id: "a2", status: "withdrawn" });
    await insertApplication({ id: "a3" });
    await expect(insertApplication({ id: "a4" })).rejects.toThrow("UNIQUE constraint failed: author_applications.user_id");
    await insertUser({ id: "u2" });
    await insertApplication({ id: "a5", user_id: "u2" });
  });
});

describe("author_profiles", () => {
  it.each<[string, Values]>([
    ["author_profiles_public_name", { public_name: "A" }],
    ["author_profiles_public_name", { public_name: "A".repeat(51) }],
    ["author_profiles_bio", { bio: "A".repeat(501) }],
    ["author_profiles_version", { version: 0 }],
    ["author_profiles_public_name_key", { public_name_key: "" }],
  ])("%s refuses %o", async (constraint, values) => {
    await expect(insertProfile(values)).rejects.toThrow(constraint);
  });
});

describe("author_profiles.public_name_key", () => {
  it("is unique, and rows without one don't clash", async () => {
    await insertUser({ id: "u2" });
    await insertUser({ id: "u3" });
    await insertUser({ id: "u4" });
    await insertProfile({ public_name_key: "darasok" });
    await expect(insertProfile({ user_id: "u2", public_name_key: "darasok" })).rejects.toThrow("UNIQUE constraint failed: author_profiles.public_name_key");
    await insertProfile({ user_id: "u3" });
    await insertProfile({ user_id: "u4" });
  });
});

describe("deleting a user", () => {
  it("takes their applications and profile along", async () => {
    await insertApplication();
    await insertProfile();
    await client.execute("delete from user where id = 'u1'");
    const { rows } = await client.execute("select (select count(*) from author_applications) + (select count(*) from author_profiles) as left_over");
    expect(rows[0]!.left_over).toBe(0);
  });

  it("is refused while they own a course", async () => {
    await insert({
      table: "courses",
      row: { id: "c1", slug: "one", title: "One", owner_id: "u1", created_at: NOW, updated_at: NOW },
    });
    await expect(client.execute("delete from user where id = 'u1'")).rejects.toThrow("FOREIGN KEY constraint failed");
  });
});

describe("courses.owner_id", () => {
  it("can't be left out or cleared", async () => {
    const course = { id: "c1", slug: "one", title: "One", created_at: NOW, updated_at: NOW };
    await expect(insert({ table: "courses", row: course })).rejects.toThrow("COURSE_OWNER_REQUIRED");
    await insert({ table: "courses", row: { ...course, owner_id: "u1" } });
    await expect(client.execute("update courses set owner_id = null")).rejects.toThrow("COURSE_OWNER_REQUIRED");
  });
});

import type { Client } from "@libsql/client";
import { beforeEach, expect, it } from "vitest";
import { createTestDb } from "#server/testing/db";
import { insertTestAuthor, insertTestUser, TEST_AUTHOR_ID } from "#server/testing/users";

// The database is the last guard (M28, decision 0078): these hold even if a service had a bug. Raw SQL on purpose.

type Values = Record<string, string | number | null>;
let client: Client;

function insertReport(values: Values = {}) {
  const row: Values = { id: "r1", course_id: "c1", reporter_user_id: "u1", reason: "spam", created_at: 1, ...values };
  const columns = Object.keys(row);
  return client.execute({ sql: `insert into course_reports (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`, args: Object.values(row) });
}

beforeEach(async () => {
  const created = await createTestDb();
  ({ client } = created);
  await insertTestAuthor({ db: created.db });
  await insertTestUser({ db: created.db, id: "u1" });
  await client.execute({ sql: "insert into courses (id, slug, title, owner_id, created_at, updated_at) values ('c1', 'one', 'One', ?, 1, 1)", args: [TEST_AUTHOR_ID] });
});

it.each<[string, Values]>([
  ["course_reports_reason", { reason: "boring" }],
  ["course_reports_note", { note: " " }],
  ["course_reports_note", { note: "x".repeat(501) }],
  ["course_reports_other_note", { reason: "other" }],
  ["course_reports_status", { status: "closed", resolved_at: 2, resolved_by: "a" }],
  ["course_reports_resolved", { status: "dismissed" }],
  ["course_reports_resolved", { status: "dismissed", resolved_at: 2 }],
  ["course_reports_resolved", { resolved_at: 2, resolved_by: "a" }],
])("%s refuses %o", async (constraint, values) => {
  await expect(insertReport(values)).rejects.toThrow(constraint);
});

it("allows one open report per learner and course, and any number of closed ones", async () => {
  const closed = { status: "dismissed", resolved_at: 2, resolved_by: "a" };
  await insertReport({ id: "r1", ...closed });
  await insertReport({ id: "r2", ...closed });
  await insertReport({ id: "r3" });
  await expect(insertReport({ id: "r4" })).rejects.toThrow("UNIQUE constraint failed: course_reports.course_id, course_reports.reporter_user_id");
});

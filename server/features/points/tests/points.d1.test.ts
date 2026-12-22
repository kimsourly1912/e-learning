import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { definePointsTests } from "./scenarios";

// The Worker's driver: drizzle's D1 batch is separate code from libsql's. The guarded upserts (INSERT ... SELECT
// ... ON CONFLICT), the one-statement streak update and the rebuild script's window functions must all work here
// too (data-model.md "Check during the first build step": guarded upsert on D1).

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("points awards on local D1", () => {
  definePointsTests(() => db);
});

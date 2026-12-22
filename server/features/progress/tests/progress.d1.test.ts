import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { defineProgressTests } from "./scenarios";

// The Worker's driver: drizzle's D1 batch is separate code from libsql's. The heartbeat's compare-and-set
// (`last_beat_at is ?`, null included), the upserts with a WHERE on their update and the points steps in the same
// batch must behave the same here.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("progress on local D1", { timeout: 30_000 }, () => {
  defineProgressTests(() => db);
});

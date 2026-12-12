// The Worker's driver: the cascade, the guarded user delete and the outbox and audit statements run here too.
import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import type { Db } from "#server/utils/db";
import { defineAccountTests } from "./scenarios";

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("account deletion on local D1", { timeout: 60_000 }, () => {
  defineAccountTests(() => db);
});

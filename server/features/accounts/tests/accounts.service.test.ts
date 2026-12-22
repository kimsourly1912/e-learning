// Account deletion on SQLite built from the real migrations. The same scenarios run on local D1 in accounts.d1.test.ts.
import { beforeEach, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineAccountTests } from "./scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("account deletion", () => {
  defineAccountTests(() => db);
});

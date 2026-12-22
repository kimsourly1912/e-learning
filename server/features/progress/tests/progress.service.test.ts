import { beforeEach, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineProgressTests } from "./scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("progress on SQLite", () => {
  defineProgressTests(() => db);
});

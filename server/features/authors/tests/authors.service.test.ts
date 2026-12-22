import { beforeAll, describe } from "vitest";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineAuthorTests } from "./scenarios";

let db: Db;

beforeAll(async () => {
  ({ db } = await createTestDb());
});

describe("authors on SQLite", () => defineAuthorTests(() => db));

import { beforeEach, describe } from "vitest";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineReportTests } from "./scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

describe("nickname reports on SQLite", () => {
  defineReportTests(() => db);
});

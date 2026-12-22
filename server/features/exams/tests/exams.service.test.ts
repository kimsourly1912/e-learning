import { beforeEach, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineExamTests } from "./exams.scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("final exam on SQLite", () => {
  defineExamTests(() => db);
});

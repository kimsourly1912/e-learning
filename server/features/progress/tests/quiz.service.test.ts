import { beforeEach, describe } from "vitest";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineQuizTests } from "./quiz.scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

describe("lesson quizzes on SQLite", () => {
  defineQuizTests(() => db);
});

import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import type { Db } from "#server/utils/db";
import { defineQuizTests } from "./quiz.scenarios";

// The Worker's driver: the try, the completion upsert with a WHERE on its update and the points steps share one
// batch, and two racing first passes must pay once here too.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("lesson quizzes on local D1", { timeout: 30_000 }, () => {
  defineQuizTests(() => db);
});

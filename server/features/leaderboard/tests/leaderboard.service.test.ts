import { beforeEach, describe } from "vitest";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineLeaderboardTests } from "./scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

describe("leaderboard on SQLite", () => {
  defineLeaderboardTests(() => db);
});

// The Worker's driver: the board reads (an IN subquery of visible learners on the board index) and the Monday
// job's multi-row badge insert run here too.
import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { defineLeaderboardTests } from "./scenarios";

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("leaderboard on local D1", () => {
  defineLeaderboardTests(() => db);
});

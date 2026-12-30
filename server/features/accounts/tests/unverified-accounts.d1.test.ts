// The Worker's driver: the guarded delete rolls the batch back here too.
import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { defineUnverifiedAccountTests } from "./unverified-accounts.scenarios";

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("unverified accounts on local D1", { timeout: 60_000 }, () => {
  defineUnverifiedAccountTests(() => db);
});

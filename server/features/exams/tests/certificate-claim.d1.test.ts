import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { defineClaimTests } from "./certificate-claim.scenarios";

// The Worker's driver: the claim's batch (course finish, the certificate's insert ... select guarded on the exam still
// being off, points) and the save guard on the course's switch must hold on D1 too.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("certificate claim and the exam switch on local D1", { timeout: 60_000 }, () => {
  defineClaimTests(() => db);
});

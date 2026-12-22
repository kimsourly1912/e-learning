import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { defineCertificateTests } from "./certificates.scenarios";

// The Worker's driver: the typo fix's batch (guard, profile update, outbox and audit rows) and the name lock's trigger
// must behave the same on local D1.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("certificates on local D1", { timeout: 60_000 }, () => {
  defineCertificateTests(() => db);
});

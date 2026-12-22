import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { defineExamTests } from "./exams.scenarios";

// The Worker's driver: the start (try plus copied questions in pieces), the guarded close with the course finish,
// the certificate's unique keys and the points steps share batches, and racing starts and submits must leave one try
// and one certificate here too.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("final exam on local D1", { timeout: 60_000 }, () => {
  defineExamTests(() => db);
});

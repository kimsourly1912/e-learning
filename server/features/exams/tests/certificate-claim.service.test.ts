import { beforeEach, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineClaimTests } from "./certificate-claim.scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("certificate claim and the exam switch on SQLite", () => {
  defineClaimTests(() => db);
});

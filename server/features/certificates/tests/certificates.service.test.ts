import { beforeEach, describe } from "vitest";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineCertificateTests } from "./certificates.scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

describe("certificates on SQLite", () => {
  defineCertificateTests(() => db);
});

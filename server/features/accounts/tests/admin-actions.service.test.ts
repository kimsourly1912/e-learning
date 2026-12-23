import { beforeAll, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineAdminActionTests } from "./admin-actions.scenarios";

let db: Db;

beforeAll(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("admin actions", () => defineAdminActionTests(() => db));

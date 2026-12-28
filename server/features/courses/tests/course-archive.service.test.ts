import { beforeAll, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineCourseArchiveTests } from "./course-archive.scenarios";

let db: Db;

beforeAll(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("archived courses", () => defineCourseArchiveTests(() => db));

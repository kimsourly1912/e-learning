import { beforeAll, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineClosedCourseTests } from "./closed-course.scenarios";

let db: Db;

beforeAll(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("closed courses", () => defineClosedCourseTests(() => db));

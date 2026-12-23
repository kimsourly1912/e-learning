import { beforeEach, describe } from "vitest";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineCourseReportTests } from "./course-reports.scenarios";
import { defineReportTests } from "./scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("nickname reports on SQLite", () => {
  defineReportTests(() => db);
});

describe("course reports on SQLite", { timeout: 60_000 }, () => {
  defineCourseReportTests(() => db);
});

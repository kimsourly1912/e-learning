// The Worker's driver: the once-per-reporter key, the grouped queue read and the guarded resolve batch run here too.
import { afterAll, beforeAll, describe } from "vitest";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { defineCourseReportTests } from "./course-reports.scenarios";
import { defineReportTests } from "./scenarios";

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("nickname reports on local D1", () => {
  defineReportTests(() => db);
});

describe("course reports on local D1", { timeout: 60_000 }, () => {
  defineCourseReportTests(() => db);
});

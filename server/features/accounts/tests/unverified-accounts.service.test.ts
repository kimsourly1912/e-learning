// Unverified accounts on SQLite built from the real migrations. The same scenarios run on local D1.
import { beforeEach, describe, expect, it } from "vitest";
import { user } from "#server/db/schema/auth";
import { UNVERIFIED_ACCOUNTS_PER_PAGE, UNVERIFIED_ACCOUNTS_PER_RUN } from "#server/features/accounts/accounts.rules";
import { deleteOldUnverifiedAccounts } from "#server/features/accounts/unverified-accounts.service";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { defineUnverifiedAccountTests, NOW } from "./unverified-accounts.scenarios";

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

describe("unverified accounts", () => {
  defineUnverifiedAccountTests(() => db);

  it("deletes a bounded number a run and takes the rest next time", async () => {
    const extra = 3;
    const at = new Date(0);
    const rows = Array.from({ length: UNVERIFIED_ACCOUNTS_PER_RUN + extra }, (_, index) => ({ id: `old-${index}`, name: "Old", email: `old-${index}@example.com`, createdAt: at, updatedAt: at }));
    for (let start = 0; start < rows.length; start += UNVERIFIED_ACCOUNTS_PER_PAGE) await db.insert(user).values(rows.slice(start, start + UNVERIFIED_ACCOUNTS_PER_PAGE));
    expect(await deleteOldUnverifiedAccounts({ db, now: NOW })).toEqual({ deleted: UNVERIFIED_ACCOUNTS_PER_RUN, skipped: 0 });
    expect(await deleteOldUnverifiedAccounts({ db, now: NOW })).toEqual({ deleted: extra, skipped: 0 });
  });
});

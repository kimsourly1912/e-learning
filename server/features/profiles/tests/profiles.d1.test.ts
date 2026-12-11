import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureProfile, updateMyProfile } from "#server/features/profiles/profiles.service";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

// D1 words constraint errors differently from libsql, and drizzle wraps them in its own error. The
// NICKNAME_TAKEN mapping and the version guard must work on the Worker's driver too.

const NOW = Date.parse("2026-12-11T00:00:00Z");
let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestUser({ db, id: "u1" });
  await insertTestUser({ db, id: "u2" });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("profiles on local D1", () => {
  it("a nickname another learner holds gets NICKNAME_TAKEN; a stale version gets VERSION_CONFLICT", async () => {
    await ensureProfile({ db, userId: "u1", now: NOW });
    await ensureProfile({ db, userId: "u2", now: NOW });
    await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, nickname: "Dara" }, now: NOW });

    await expect(updateMyProfile({ db, userId: "u2", input: { expectedVersion: 1, nickname: "DARA" }, now: NOW }))
      .rejects.toMatchObject({ code: "NICKNAME_TAKEN" });
    await expect(updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, avatarId: "fox" }, now: NOW }))
      .rejects.toMatchObject({ code: "VERSION_CONFLICT" });
  });
});

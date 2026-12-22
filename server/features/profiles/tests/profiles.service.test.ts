import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { profiles } from "#server/db/schema/profiles";
import { user } from "#server/db/schema/auth";
import { ensureProfile, getMyProfile, updateMyProfile } from "#server/features/profiles/profiles.service";
import { NICKNAME_CHANGE_WAIT_MS } from "#server/features/profiles/profiles.rules";
import { createTestDb } from "#server/testing/db";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";

const NOW = Date.parse("2026-12-11T00:00:00Z");
let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
  await insertTestUser({ db, id: "u1" });
  await insertTestUser({ db, id: "u2" });
});

async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { code?: string; status?: number; data?: Record<string, unknown> };
  }
  throw new Error("expected an error");
}

describe("ensureProfile", () => {
  it("makes a starting profile once, and running it twice at once makes one row", async () => {
    const [a, b] = await Promise.all([
      ensureProfile({ db, userId: "u1", now: NOW }),
      ensureProfile({ db, userId: "u1", now: NOW }),
    ]);
    expect(a.nickname).toMatch(/^Learner\d{4}$/);
    expect(b.nickname).toBe(a.nickname);
    expect(a).toMatchObject({ avatarId: "owl", version: 1, nicknameChangedAt: null, hideFromLeaderboard: false });
    const rows = await db.select().from(profiles).all();
    expect(rows).toHaveLength(1);
  });

  it("tries another starting nickname when one is taken", async () => {
    let calls = 0;
    // The first pick always collides with u1's nickname; the next pick is free.
    const randomInt = () => (calls++ === 0 ? 0 : 1);
    await ensureProfile({ db, userId: "u1", now: NOW, randomInt: () => 0 });
    const second = await ensureProfile({ db, userId: "u2", now: NOW, randomInt });
    expect(second.nickname).toBe("Learner1001");
  });

  it("heals a missing profile on read", async () => {
    const view = await getMyProfile({ db, userId: "u1", now: NOW });
    expect(view).toMatchObject({ version: 1, nextNicknameChangeAt: null });
  });
});

describe("updateMyProfile", () => {
  it("changes nickname, avatar and leaderboard choice and bumps the version", async () => {
    const view = await updateMyProfile({
      db,
      userId: "u1",
      input: { expectedVersion: 1, nickname: "Dara", avatarId: "fox", hideFromLeaderboard: true },
      now: NOW,
    });
    expect(view).toMatchObject({
      nickname: "Dara",
      avatarId: "fox",
      hideFromLeaderboard: true,
      version: 2,
      nicknameChangedAt: NOW,
      nextNicknameChangeAt: NOW + NICKNAME_CHANGE_WAIT_MS,
    });
  });

  it("a stale version gets 409 VERSION_CONFLICT with the current version", async () => {
    await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, avatarId: "fox" }, now: NOW });
    const error = await errorOf(updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, avatarId: "cat" }, now: NOW }));
    expect(error).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: 2 } });
  });

  it("two racing saves from one learner: one wins, the other gets VERSION_CONFLICT", async () => {
    await ensureProfile({ db, userId: "u1", now: NOW });
    const results = await Promise.allSettled([
      updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, avatarId: "fox" }, now: NOW }),
      updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, avatarId: "cat" }, now: NOW }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("two learners racing for one nickname: one wins, the other gets 409 NICKNAME_TAKEN", async () => {
    await ensureProfile({ db, userId: "u1", now: NOW });
    await ensureProfile({ db, userId: "u2", now: NOW });
    const results = await Promise.allSettled([
      updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, nickname: "Dara" }, now: NOW }),
      updateMyProfile({ db, userId: "u2", input: { expectedVersion: 1, nickname: "dara" }, now: NOW }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "NICKNAME_TAKEN", status: 409 });
  });

  it("a learner may change only the case of their own nickname", async () => {
    await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, nickname: "dara" }, now: NOW });
    const later = NOW + NICKNAME_CHANGE_WAIT_MS;
    const view = await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 2, nickname: "Dara" }, now: later });
    expect(view.nickname).toBe("Dara");
  });

  it("the 30-day rule: the first change is free, the next waits 30 days", async () => {
    await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, nickname: "Dara" }, now: NOW });

    const tooSoon = NOW + NICKNAME_CHANGE_WAIT_MS - 1;
    const error = await errorOf(updateMyProfile({ db, userId: "u1", input: { expectedVersion: 2, nickname: "Sokha" }, now: tooSoon }));
    expect(error).toMatchObject({ code: "NICKNAME_CHANGE_TOO_SOON", status: 409, data: { nextChangeAt: NOW + NICKNAME_CHANGE_WAIT_MS } });

    // Other fields still save inside the wait.
    const avatar = await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 2, avatarId: "cat" }, now: tooSoon });
    expect(avatar.version).toBe(3);

    const onTime = await updateMyProfile({
      db,
      userId: "u1",
      input: { expectedVersion: 3, nickname: "Sokha" },
      now: NOW + NICKNAME_CHANGE_WAIT_MS,
    });
    expect(onTime.nickname).toBe("Sokha");
  });

  it("refuses a banned nickname with 400 NICKNAME_NOT_ALLOWED", async () => {
    const error = await errorOf(updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, nickname: "Admin" }, now: NOW }));
    expect(error).toMatchObject({ code: "NICKNAME_NOT_ALLOWED", status: 400 });
  });

  it("saving nothing new changes nothing", async () => {
    const first = await getMyProfile({ db, userId: "u1", now: NOW });
    const view = await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, avatarId: first.avatarId }, now: NOW });
    expect(view.version).toBe(1);
  });

  it("never touches the author flag", async () => {
    await updateMyProfile({ db, userId: "u1", input: { expectedVersion: 1, nickname: "Dara" }, now: NOW });
    const row = await db.select({ isAdmin: user.isAdmin, authorStatus: user.authorStatus }).from(user).where(eq(user.id, "u1")).get();
    expect(row).toEqual({ isAdmin: false, authorStatus: "none" });
  });
});

describe("profiles constraints (the database is the last guard)", () => {
  it("the unique index ignores case", async () => {
    await ensureProfile({ db, userId: "u1", now: NOW });
    await db.update(profiles).set({ nickname: "Dara" }).where(eq(profiles.userId, "u1"));
    await ensureProfile({ db, userId: "u2", now: NOW });
    await expect(db.update(profiles).set({ nickname: "DARA" }).where(eq(profiles.userId, "u2"))).rejects.toThrow();
  });

  it.each(["ab", "a".repeat(21), "has space", "dash-name", "émile"])("the CHECK refuses %j", async (nickname) => {
    await ensureProfile({ db, userId: "u1", now: NOW });
    await expect(db.update(profiles).set({ nickname }).where(eq(profiles.userId, "u1"))).rejects.toThrow();
  });

  it("deleting the user deletes the profile", async () => {
    await ensureProfile({ db, userId: "u1", now: NOW });
    await db.delete(user).where(eq(user.id, "u1"));
    const count = await db.get<{ n: number }>(sql`select count(*) as n from profiles`);
    expect(count?.n).toBe(0);
  });
});

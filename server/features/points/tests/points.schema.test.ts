import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "#server/testing/db";

// The database is the last guard: these constraints hold even if the service had a bug. Raw SQL on purpose.

let client: Client;

const NOW = 1_796_000_000_000;

async function run(sql: string) {
  return client.execute(sql);
}

async function count(table: string) {
  const result = await run(`select count(*) as n from ${table}`);
  return Number(result.rows[0]?.n);
}

beforeEach(async () => {
  ({ client } = await createTestDb());
  await run(`insert into user (id, name, email, email_verified, created_at, updated_at) values ('u1', 'u1', 'u1@example.com', 1, ${NOW}, ${NOW}), ('u2', 'u2', 'u2@example.com', 1, ${NOW}, ${NOW})`);
});

function insertEvent(values: string) {
  return run(`insert into point_events (id, user_id, reason, item_key, points, local_date, week_start, created_at) values (${values}, '2026-12-11', '2026-12-07', ${NOW})`);
}

describe("point_events", () => {
  it("pays once per learner, reason and item", async () => {
    await insertEvent(`'e1', 'u1', 'lesson_done', 'l1', 5`);
    await expect(insertEvent(`'e2', 'u1', 'lesson_done', 'l1', 5`)).rejects.toThrow(/UNIQUE/);
    await expect(insertEvent(`'e3', 'u1', 'quiz_first_pass', 'l1', 20`)).resolves.toBeDefined();
    await expect(insertEvent(`'e4', 'u2', 'lesson_done', 'l1', 5`)).resolves.toBeDefined();
  });

  it("refuses an unknown reason and points outside 1 to 1000", async () => {
    await expect(insertEvent(`'e1', 'u1', 'login', 'x', 5`)).rejects.toThrow(/point_events_reason/);
    await expect(insertEvent(`'e1', 'u1', 'lesson_done', 'x', 0`)).rejects.toThrow(/point_events_points/);
    await expect(insertEvent(`'e1', 'u1', 'lesson_done', 'x', 1001`)).rejects.toThrow(/point_events_points/);
  });

  it("names its item in plain text, with no foreign key: a lesson id that doesn't exist is fine", async () => {
    await expect(insertEvent(`'e1', 'u1', 'lesson_done', 'no-such-lesson', 5`)).resolves.toBeDefined();
  });

  it("refuses an unknown user", async () => {
    await expect(insertEvent(`'e1', 'nobody', 'lesson_done', 'l1', 5`)).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe("weekly_points and learner_stats", () => {
  it("one weekly row per learner and week, never below zero", async () => {
    await run(`insert into weekly_points (user_id, week_start, points, reached_at) values ('u1', '2026-12-07', 5, ${NOW})`);
    await expect(run(`insert into weekly_points (user_id, week_start, points, reached_at) values ('u1', '2026-12-07', 5, ${NOW})`)).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(run(`update weekly_points set points = -1`)).rejects.toThrow(/weekly_points_points/);
  });

  it("one stats row per learner; total never below zero; longest streak never below current", async () => {
    const insert = (values: string) =>
      run(`insert into learner_stats (user_id, total_points, total_reached_at, current_streak, longest_streak, last_active_date, updated_at) values (${values}, ${NOW})`);
    await insert(`'u1', 5, ${NOW}, 1, 1, '2026-12-11'`);
    await expect(insert(`'u1', 5, ${NOW}, 1, 1, '2026-12-11'`)).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(insert(`'u2', -5, ${NOW}, 0, 0, null`)).rejects.toThrow(/learner_stats_total_points/);
    await expect(insert(`'u2', 5, ${NOW}, 3, 2, '2026-12-11'`)).rejects.toThrow(/learner_stats_streaks/);
    await expect(insert(`'u2', 5, ${NOW}, -1, 0, '2026-12-11'`)).rejects.toThrow(/learner_stats_streaks/);
  });
});

describe("user_badges", () => {
  const insert = (values: string) => run(`insert into user_badges (user_id, badge, awarded_at, week_start) values (${values})`);

  it("gives each badge once and refuses unknown badges", async () => {
    await insert(`'u1', 'streak_7', ${NOW}, null`);
    await expect(insert(`'u1', 'streak_7', ${NOW}, null`)).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(insert(`'u1', 'streak_100', ${NOW}, null`)).rejects.toThrow(/user_badges_badge/);
  });

  it("only weekly_top_10 carries a week, and it always does", async () => {
    await expect(insert(`'u1', 'weekly_top_10', ${NOW}, null`)).rejects.toThrow(/user_badges_week_start/);
    await expect(insert(`'u1', 'first_lesson', ${NOW}, '2026-12-07'`)).rejects.toThrow(/user_badges_week_start/);
    await expect(insert(`'u1', 'weekly_top_10', ${NOW}, '2026-12-07'`)).resolves.toBeDefined();
  });
});

describe("account delete", () => {
  it("removes a learner's ledger, totals, stats and badges with the user row, and leaves others", async () => {
    for (const userId of ["u1", "u2"]) {
      await insertEvent(`'e-${userId}', '${userId}', 'lesson_done', 'l1', 5`);
      await run(`insert into weekly_points (user_id, week_start, points, reached_at) values ('${userId}', '2026-12-07', 5, ${NOW})`);
      await run(`insert into learner_stats (user_id, total_points, total_reached_at, updated_at) values ('${userId}', 5, ${NOW}, ${NOW})`);
      await run(`insert into user_badges (user_id, badge, awarded_at) values ('${userId}', 'first_lesson', ${NOW})`);
    }
    await run(`delete from user where id = 'u1'`);
    for (const table of ["point_events", "weekly_points", "learner_stats", "user_badges"]) {
      expect(await count(table), table).toBe(1);
    }
  });
});

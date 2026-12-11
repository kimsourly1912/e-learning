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
  await run(`insert into courses (id, slug, title, created_at, updated_at) values ('c1', 'one', 'One', ${NOW}, ${NOW}), ('c2', 'two', 'Two', ${NOW}, ${NOW})`);
  await run(`insert into sections (id, course_id, title, created_at, updated_at) values ('s1', 'c1', 'S1', ${NOW}, ${NOW}), ('s2', 'c2', 'S2', ${NOW}, ${NOW})`);
  await run(`insert into lessons (id, course_id, section_id, type, title, duration_seconds, video_source, video_ref, created_at, updated_at) values
    ('l1', 'c1', 's1', 'video', 'L1', 300, 'youtube', 'dQw4w9WgXcQ', ${NOW}, ${NOW}),
    ('l2', 'c2', 's2', 'video', 'L2', 300, 'youtube', 'dQw4w9WgXcQ', ${NOW}, ${NOW})`);
  await run(`insert into course_progress (user_id, course_id, started_at, last_lesson_id, last_activity_at) values ('u1', 'c1', ${NOW}, 'l1', ${NOW})`);
});

function insertLessonProgress(values: string, columns = "user_id, course_id, lesson_id, created_at, updated_at") {
  return run(`insert into lesson_progress (${columns}) values (${values})`);
}

describe("course_progress", () => {
  it("one row per learner and course", async () => {
    await expect(run(`insert into course_progress (user_id, course_id, started_at, last_activity_at) values ('u1', 'c1', ${NOW}, ${NOW})`)).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(run(`insert into course_progress (user_id, course_id, started_at, last_activity_at) values ('u2', 'c1', ${NOW}, ${NOW})`)).resolves.toBeDefined();
  });

  it("refuses an unknown user, course or last lesson", async () => {
    await expect(run(`insert into course_progress (user_id, course_id, started_at, last_activity_at) values ('nobody', 'c1', ${NOW}, ${NOW})`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(run(`insert into course_progress (user_id, course_id, started_at, last_activity_at) values ('u2', 'nope', ${NOW}, ${NOW})`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(run(`insert into course_progress (user_id, course_id, started_at, last_lesson_id, last_activity_at) values ('u2', 'c1', ${NOW}, 'nope', ${NOW})`)).rejects.toThrow(/FOREIGN KEY/);
  });

  it("restricts deleting a started course", async () => {
    await expect(run(`delete from courses where id = 'c1'`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(run(`delete from courses where id = 'c2'`)).resolves.toBeDefined();
  });

  it("clears last_lesson_id when that lesson is deleted", async () => {
    await run(`update course_progress set last_lesson_id = 'l1'`);
    // No lesson_progress points at l1, so it can be deleted; the pointer goes, the row stays.
    await run(`delete from lessons where id = 'l1'`);
    const row = await run(`select last_lesson_id from course_progress where user_id = 'u1'`);
    expect(row.rows[0]?.last_lesson_id).toBeNull();
  });
});

describe("lesson_progress", () => {
  it("needs a started course: no lesson progress without its course_progress row", async () => {
    await expect(insertLessonProgress(`'u2', 'c1', 'l1', ${NOW}, ${NOW}`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertLessonProgress(`'u1', 'c1', 'l1', ${NOW}, ${NOW}`)).resolves.toBeDefined();
  });

  it("refuses a lesson from another course", async () => {
    await expect(insertLessonProgress(`'u1', 'c1', 'l2', ${NOW}, ${NOW}`)).rejects.toThrow(/FOREIGN KEY/);
  });

  it("one row per learner and lesson", async () => {
    await insertLessonProgress(`'u1', 'c1', 'l1', ${NOW}, ${NOW}`);
    await expect(insertLessonProgress(`'u1', 'c1', 'l1', ${NOW}, ${NOW}`)).rejects.toThrow(/UNIQUE|PRIMARY/);
  });

  it("restricts deleting a lesson with progress, so it is soft-removed instead", async () => {
    await insertLessonProgress(`'u1', 'c1', 'l1', ${NOW}, ${NOW}`);
    await expect(run(`delete from lessons where id = 'l1'`)).rejects.toThrow(/FOREIGN KEY/);
  });

  it("refuses a negative position, an unknown way of completion, and completed_at without completed_via", async () => {
    const columns = "user_id, course_id, lesson_id, video_position_seconds, completed_at, completed_via, created_at, updated_at";
    await expect(insertLessonProgress(`'u1', 'c1', 'l1', -1, null, null, ${NOW}, ${NOW}`, columns)).rejects.toThrow(/lesson_progress_position/);
    await expect(insertLessonProgress(`'u1', 'c1', 'l1', 0, ${NOW}, 'guess', ${NOW}, ${NOW}`, columns)).rejects.toThrow(/lesson_progress_completed_via/);
    await expect(insertLessonProgress(`'u1', 'c1', 'l1', 0, ${NOW}, null, ${NOW}, ${NOW}`, columns)).rejects.toThrow(/lesson_progress_completed/);
    await expect(insertLessonProgress(`'u1', 'c1', 'l1', 0, null, 'video', ${NOW}, ${NOW}`, columns)).rejects.toThrow(/lesson_progress_completed/);
    for (const via of ["video", "document", "quiz", "carryover"]) {
      await run(`delete from lesson_progress`);
      await expect(insertLessonProgress(`'u1', 'c1', 'l1', 0, ${NOW}, '${via}', ${NOW}, ${NOW}`, columns)).resolves.toBeDefined();
    }
  });

  it("goes with the user: deleting the user removes their course and lesson progress", async () => {
    await insertLessonProgress(`'u1', 'c1', 'l1', ${NOW}, ${NOW}`);
    await run(`delete from user where id = 'u1'`);
    expect(await count("course_progress")).toBe(0);
    expect(await count("lesson_progress")).toBe(0);
  });
});

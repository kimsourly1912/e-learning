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
  await run(`insert into user (id, name, email, email_verified, created_at, updated_at) values ('u1', 'u1', 'u1@example.com', 1, ${NOW}, ${NOW}), ('owner', 'owner', 'owner@example.com', 1, ${NOW}, ${NOW}), ('u2', 'u2', 'u2@example.com', 1, ${NOW}, ${NOW})`);
  await run(`insert into courses (owner_id, id, slug, title, created_at, updated_at) values ('owner', 'c1', 'one', 'One', ${NOW}, ${NOW}), ('owner', 'c2', 'two', 'Two', ${NOW}, ${NOW})`);
  await run(`insert into sections (id, course_id, title, created_at, updated_at) values ('s1', 'c1', 'S1', ${NOW}, ${NOW}), ('s2', 'c2', 'S2', ${NOW}, ${NOW})`);
  await run(`insert into lessons (id, course_id, section_id, type, title, slug, duration_seconds, video_source, video_ref, created_at, updated_at) values
    ('l1', 'c1', 's1', 'video', 'L1', 'l1', 300, 'youtube', 'dQw4w9WgXcQ', ${NOW}, ${NOW}),
    ('l2', 'c2', 's2', 'video', 'L2', 'l2', 300, 'youtube', 'dQw4w9WgXcQ', ${NOW}, ${NOW})`);
  await run(`insert into course_progress (user_id, course_id, started_at, last_lesson_id, last_activity_at) values ('u1', 'c1', ${NOW}, 'l1', ${NOW})`);
});

interface InsertLessonProgressOptions {
  values: string;
  columns?: string;
}

function insertLessonProgress(options: InsertLessonProgressOptions) {
  const { values, columns = "user_id, course_id, lesson_id, created_at, updated_at" } = options;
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
    await expect(insertLessonProgress({ values: `'u2', 'c1', 'l1', ${NOW}, ${NOW}` })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertLessonProgress({ values: `'u1', 'c1', 'l1', ${NOW}, ${NOW}` })).resolves.toBeDefined();
  });

  it("refuses a lesson from another course", async () => {
    await expect(insertLessonProgress({ values: `'u1', 'c1', 'l2', ${NOW}, ${NOW}` })).rejects.toThrow(/FOREIGN KEY/);
  });

  it("one row per learner and lesson", async () => {
    await insertLessonProgress({ values: `'u1', 'c1', 'l1', ${NOW}, ${NOW}` });
    await expect(insertLessonProgress({ values: `'u1', 'c1', 'l1', ${NOW}, ${NOW}` })).rejects.toThrow(/UNIQUE|PRIMARY/);
  });

  it("restricts deleting a lesson with progress, so it is soft-removed instead", async () => {
    await insertLessonProgress({ values: `'u1', 'c1', 'l1', ${NOW}, ${NOW}` });
    await expect(run(`delete from lessons where id = 'l1'`)).rejects.toThrow(/FOREIGN KEY/);
  });

  it("refuses a negative position, an unknown way of completion, and completed_at without completed_via", async () => {
    const columns = "user_id, course_id, lesson_id, video_position_seconds, completed_at, completed_via, created_at, updated_at";
    await expect(insertLessonProgress({ values: `'u1', 'c1', 'l1', -1, null, null, ${NOW}, ${NOW}`, columns })).rejects.toThrow(/lesson_progress_position/);
    await expect(insertLessonProgress({ values: `'u1', 'c1', 'l1', 0, ${NOW}, 'guess', ${NOW}, ${NOW}`, columns })).rejects.toThrow(/lesson_progress_completed_via/);
    await expect(insertLessonProgress({ values: `'u1', 'c1', 'l1', 0, ${NOW}, null, ${NOW}, ${NOW}`, columns })).rejects.toThrow(/lesson_progress_completed/);
    await expect(insertLessonProgress({ values: `'u1', 'c1', 'l1', 0, null, 'video', ${NOW}, ${NOW}`, columns })).rejects.toThrow(/lesson_progress_completed/);
    for (const via of ["video", "document", "quiz", "carryover"]) {
      await run(`delete from lesson_progress`);
      await expect(insertLessonProgress({ values: `'u1', 'c1', 'l1', 0, ${NOW}, '${via}', ${NOW}, ${NOW}`, columns })).resolves.toBeDefined();
    }
  });

  it("goes with the user: deleting the user removes their course and lesson progress", async () => {
    await insertLessonProgress({ values: `'u1', 'c1', 'l1', ${NOW}, ${NOW}` });
    await run(`delete from user where id = 'u1'`);
    expect(await count("course_progress")).toBe(0);
    expect(await count("lesson_progress")).toBe(0);
  });
});

describe("quiz_attempts", () => {
  const columns = "id, user_id, course_id, lesson_id, answers_json, correct_count, question_count, score_percent, passed, created_at";
  function insertAttempt(values: Partial<Record<string, string | number>> = {}) {
    const row = { id: "'a1'", user_id: "'u1'", course_id: "'c1'", lesson_id: "'l1'", answers_json: "'[]'", correct_count: 7, question_count: 10, score_percent: 70, passed: 1, created_at: NOW, ...values };
    return run(`insert into quiz_attempts (${columns}) values (${columns.split(", ").map((column) => row[column as keyof typeof row]).join(", ")})`);
  }

  it("takes a consistent try", async () => {
    await expect(insertAttempt()).resolves.toBeDefined();
    await expect(insertAttempt({ id: "'a2'", correct_count: 2, question_count: 3, score_percent: 66, passed: 0 })).resolves.toBeDefined();
  });

  it("refuses an unknown user, or a lesson of another course", async () => {
    await expect(insertAttempt({ user_id: "'nobody'" })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertAttempt({ course_id: "'c2'" })).rejects.toThrow(/FOREIGN KEY/);
  });

  it("refuses counts out of range and JSON that isn't valid", async () => {
    await expect(insertAttempt({ question_count: 0, correct_count: 0, score_percent: 0, passed: 0 })).rejects.toThrow(/CHECK/);
    await expect(insertAttempt({ correct_count: 11, score_percent: 110 })).rejects.toThrow(/CHECK/);
    await expect(insertAttempt({ correct_count: -1, score_percent: -10, passed: 0 })).rejects.toThrow(/CHECK/);
    await expect(insertAttempt({ answers_json: "'not json'" })).rejects.toThrow(/CHECK/);
  });

  it("refuses a score or a pass the counts don't give", async () => {
    await expect(insertAttempt({ score_percent: 71 })).rejects.toThrow(/CHECK/);
    // 6 of 10 is a fail; 7 of 10 is a pass.
    await expect(insertAttempt({ correct_count: 6, score_percent: 60, passed: 1 })).rejects.toThrow(/CHECK/);
    await expect(insertAttempt({ passed: 0 })).rejects.toThrow(/CHECK/);
    // 69 of 99 is 69.69%: the score is rounded down and it is no pass.
    await expect(insertAttempt({ correct_count: 69, question_count: 99, score_percent: 70, passed: 1 })).rejects.toThrow(/CHECK/);
    await expect(insertAttempt({ correct_count: 69, question_count: 99, score_percent: 69, passed: 0 })).resolves.toBeDefined();
  });

  it("restricts deleting a lesson with tries, and goes with its user", async () => {
    await insertAttempt();
    await expect(run(`delete from lessons where id = 'l1'`)).rejects.toThrow(/FOREIGN KEY/);
    await run(`delete from course_progress where user_id = 'u1'`);
    await run(`delete from user where id = 'u1'`);
    expect(await count("quiz_attempts")).toBe(0);
  });
});

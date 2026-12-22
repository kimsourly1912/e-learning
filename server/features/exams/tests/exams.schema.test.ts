import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "#server/testing/db";

// The database is the last guard for exam tries and certificates: these constraints hold even if the service had a
// bug. Raw SQL on purpose.

let client: Client;

const NOW = 1_796_000_000_000;
const DEADLINE = NOW + 600_000;
const CERT_ID = "7GqLx2VbN9pRtY4kWm3sZa";

async function run(sql: string) {
  return client.execute(sql);
}

function insertTry(values: Partial<Record<string, string | number | null>> = {}) {
  const row: Record<string, string | number | null> = {
    id: "'t1'",
    user_id: "'u1'",
    course_id: "'c1'",
    try_number: 1,
    status: "'open'",
    question_count: 10,
    pass_percent: 70,
    started_at: NOW,
    deadline_at: DEADLINE,
    ...values,
  };
  const columns = Object.keys(row);
  return run(`insert into exam_tries (${columns.join(", ")}) values (${columns.map((column) => row[column] ?? "null").join(", ")})`);
}

function closedTry(values: Partial<Record<string, string | number | null>> = {}) {
  return insertTry({ status: "'failed'", closed_at: NOW + 1000, closed_by: "'submit'", correct_count: 5, score_percent: 50, section_scores_json: "'[]'", ...values });
}

function insertQuestion(values: Partial<Record<string, string | number | null>> = {}) {
  const row: Record<string, string | number | null> = {
    try_id: "'t1'",
    position: 1,
    question_id: "'q1'",
    section_id: "'s1'",
    content_json: `'{"type":"true_false","prompt":"P"}'`,
    answer_key_json: `'{"correct":true}'`,
    ...values,
  };
  const columns = Object.keys(row);
  return run(`insert into exam_try_questions (${columns.join(", ")}) values (${columns.map((column) => row[column] ?? "null").join(", ")})`);
}

function insertCertificate(values: Partial<Record<string, string | number | null>> = {}) {
  const row: Record<string, string | number | null> = {
    id: `'${CERT_ID}'`,
    user_id: "'u1'",
    course_id: "'c1'",
    exam_try_id: "'t1'",
    full_name: "'Dara Sok'",
    course_title: "'Intro'",
    issued_at: NOW,
    ...values,
  };
  const columns = Object.keys(row);
  return run(`insert into certificates (${columns.join(", ")}) values (${columns.map((column) => row[column] ?? "null").join(", ")})`);
}

beforeEach(async () => {
  ({ client } = await createTestDb());
  await run(`insert into user (id, name, email, email_verified, created_at, updated_at) values ('u1', 'u1', 'u1@example.com', 1, ${NOW}, ${NOW}), ('owner', 'owner', 'owner@example.com', 1, ${NOW}, ${NOW}), ('u2', 'u2', 'u2@example.com', 1, ${NOW}, ${NOW})`);
  await run(`insert into courses (owner_id, id, slug, title, created_at, updated_at) values ('owner', 'c1', 'one', 'One', ${NOW}, ${NOW}), ('owner', 'c2', 'two', 'Two', ${NOW}, ${NOW})`);
  await run(`insert into sections (id, course_id, title, created_at, updated_at) values ('s1', 'c1', 'S1', ${NOW}, ${NOW}), ('s2', 'c1', 'S2', ${NOW}, ${NOW})`);
  await run(`insert into questions (id, course_id, pool, section_id, type, prompt, content_json, answer_key_json, created_at, updated_at) values
    ('q1', 'c1', 'exam', 's1', 'true_false', 'P1', '{}', '{"correct":true}', ${NOW}, ${NOW}),
    ('q2', 'c1', 'exam', 's2', 'true_false', 'P2', '{}', '{"correct":true}', ${NOW}, ${NOW})`);
});

describe("exam_tries", () => {
  it("one open try per learner and course; another learner or course may have its own", async () => {
    await insertTry();
    await expect(insertTry({ id: "'t2'", try_number: 2 })).rejects.toThrow(/UNIQUE/);
    await expect(insertTry({ id: "'t3'", user_id: "'u2'" })).resolves.toBeDefined();
    await expect(insertTry({ id: "'t4'", course_id: "'c2'" })).resolves.toBeDefined();
  });

  it("one try per number, so two racing starts can't both be try 2", async () => {
    await closedTry();
    await expect(closedTry({ id: "'t2'" })).rejects.toThrow(/UNIQUE/);
    await expect(closedTry({ id: "'t2'", try_number: 2 })).resolves.toBeDefined();
  });

  it("one passed try per learner and course: no retake after a pass", async () => {
    const passed = { status: "'passed'", correct_count: 7, score_percent: 70 };
    await closedTry(passed);
    await expect(closedTry({ ...passed, id: "'t2'", try_number: 2 })).rejects.toThrow(/UNIQUE/);
    await expect(closedTry({ id: "'t2'", try_number: 2 })).resolves.toBeDefined();
  });

  it("refuses an unknown status, closed_by, try number, count or a deadline not after the start", async () => {
    await expect(insertTry({ status: "'paused'" })).rejects.toThrow(/CHECK/);
    await expect(closedTry({ closed_by: "'author'" })).rejects.toThrow(/CHECK/);
    await expect(insertTry({ try_number: 0 })).rejects.toThrow(/CHECK/);
    await expect(insertTry({ question_count: 0 })).rejects.toThrow(/CHECK/);
    await expect(insertTry({ question_count: 101 })).rejects.toThrow(/CHECK/);
    await expect(insertTry({ pass_percent: 0 })).rejects.toThrow(/CHECK/);
    await expect(insertTry({ deadline_at: NOW })).rejects.toThrow(/CHECK/);
  });

  it("an open try has no close time, and a closed one has a close time, how it closed and its grade", async () => {
    await expect(insertTry({ closed_at: NOW })).rejects.toThrow(/CHECK/);
    await expect(insertTry({ status: "'failed'" })).rejects.toThrow(/CHECK/);
    for (const missing of ["closed_by", "correct_count", "score_percent", "section_scores_json"]) {
      await expect(closedTry({ [missing]: null })).rejects.toThrow(/CHECK/);
    }
    await expect(closedTry({ section_scores_json: "'not json'" })).rejects.toThrow(/CHECK/);
  });

  it("the score follows the counts, rounded down, and passed is exactly a score at or above the pass mark", async () => {
    await expect(closedTry({ correct_count: 11 })).rejects.toThrow(/CHECK/);
    await expect(closedTry({ correct_count: 5, score_percent: 60 })).rejects.toThrow(/CHECK/);
    await expect(closedTry({ status: "'passed'", correct_count: 6, score_percent: 60 })).rejects.toThrow(/CHECK/);
    await expect(closedTry({ status: "'failed'", correct_count: 7, score_percent: 70 })).rejects.toThrow(/CHECK/);
    await expect(closedTry({ question_count: 3, correct_count: 2, score_percent: 66 })).resolves.toBeDefined();
  });

  it("refuses an unknown user or course; restricts deleting a course with tries; goes with its user", async () => {
    await expect(insertTry({ user_id: "'nobody'" })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertTry({ course_id: "'nope'" })).rejects.toThrow(/FOREIGN KEY/);
    await insertTry();
    await expect(run(`delete from courses where id = 'c1'`)).rejects.toThrow(/FOREIGN KEY/);
    await insertQuestion();
    await run(`delete from user where id = 'u1'`);
    expect((await run(`select count(*) as n from exam_tries`)).rows[0]?.n).toBe(0);
    expect((await run(`select count(*) as n from exam_try_questions`)).rows[0]?.n).toBe(0);
  });
});

describe("exam_try_questions", () => {
  beforeEach(async () => {
    await insertTry();
  });

  it("one row per position and per question in a try", async () => {
    await insertQuestion();
    await expect(insertQuestion({ question_id: "'q2'", section_id: "'s2'" })).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(insertQuestion({ position: 2 })).rejects.toThrow(/UNIQUE/);
    await expect(insertQuestion({ position: 2, question_id: "'q2'", section_id: "'s2'" })).resolves.toBeDefined();
  });

  it("refuses a position out of range, bad JSON, and an answer without its time", async () => {
    await expect(insertQuestion({ position: 0 })).rejects.toThrow(/CHECK/);
    await expect(insertQuestion({ position: 101 })).rejects.toThrow(/CHECK/);
    await expect(insertQuestion({ content_json: "'{'" })).rejects.toThrow(/CHECK/);
    await expect(insertQuestion({ answer_key_json: "'{'" })).rejects.toThrow(/CHECK/);
    await expect(insertQuestion({ answer_json: "'{'", answered_at: NOW })).rejects.toThrow(/CHECK/);
    await expect(insertQuestion({ answer_json: `'{"type":"true_false","value":true}'` })).rejects.toThrow(/CHECK/);
    await expect(insertQuestion({ answered_at: NOW })).rejects.toThrow(/CHECK/);
    await expect(insertQuestion({ is_correct: 2 })).rejects.toThrow(/CHECK/);
  });

  it("refuses an unknown try, question or section, and restricts deleting a copied question or its section", async () => {
    await expect(insertQuestion({ try_id: "'nope'" })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertQuestion({ question_id: "'nope'" })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertQuestion({ section_id: "'nope'" })).rejects.toThrow(/FOREIGN KEY/);
    await insertQuestion();
    await expect(run(`delete from questions where id = 'q1'`)).rejects.toThrow(/FOREIGN KEY/);
    await run(`delete from questions where id = 'q2'`);
    // s2's question is gone; s1's copied question and the copy's section key both hold s1.
    await expect(run(`delete from sections where id = 's1'`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(run(`delete from sections where id = 's2'`)).resolves.toBeDefined();
  });
});

describe("certificates", () => {
  beforeEach(async () => {
    await closedTry({ status: "'passed'", correct_count: 7, score_percent: 70 });
  });

  it("one certificate per learner and course, and one per try", async () => {
    await insertCertificate();
    await closedTry({ id: "'t2'", try_number: 2 });
    await expect(insertCertificate({ id: "'7GqLx2VbN9pRtY4kWm3sZb'", exam_try_id: "'t2'" })).rejects.toThrow(/UNIQUE/);
    await expect(insertCertificate({ id: "'7GqLx2VbN9pRtY4kWm3sZb'" })).rejects.toThrow(/UNIQUE/);
  });

  it("its try must be this learner's try of this course", async () => {
    await closedTry({ id: "'t9'", user_id: "'u2'", status: "'passed'", correct_count: 7, score_percent: 70 });
    await expect(insertCertificate({ exam_try_id: "'t9'" })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertCertificate({ course_id: "'c2'" })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertCertificate({ exam_try_id: "'nope'" })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertCertificate()).resolves.toBeDefined();
  });

  it("the id is 22 base62 characters", async () => {
    await expect(insertCertificate({ id: "'short'" })).rejects.toThrow(/CHECK/);
    await expect(insertCertificate({ id: "'7GqLx2VbN9pRtY4kWm3sZ-'" })).rejects.toThrow(/CHECK/);
  });

  it("the full name holds Latin letters, spaces, hyphens and apostrophes only (owner's decision, Dec 12)", async () => {
    // Khmer script, a digit, a period, an emoji and ĸ (not in the font) are refused.
    for (const name of ["សុខ ដារា", "Dara 2", "D. Sok", "Dara 🙂", "ĸara"]) {
      await expect(insertCertificate({ full_name: `'${name}'` }), name).rejects.toThrow(/CHECK/);
    }
    await expect(insertCertificate({ full_name: "'   '" })).rejects.toThrow(/CHECK/);
    await expect(insertCertificate({ full_name: `'${"a".repeat(101)}'` })).rejects.toThrow(/CHECK/);
    await expect(insertCertificate({ full_name: "'José O''Neil-Søk Łukasz'" })).resolves.toBeDefined();
  });

  it("restricts deleting the course, and goes with its user", async () => {
    await insertCertificate();
    await expect(run(`delete from courses where id = 'c1'`)).rejects.toThrow(/FOREIGN KEY/);
    await run(`delete from user where id = 'u1'`);
    expect((await run(`select count(*) as n from certificates`)).rows[0]?.n).toBe(0);
  });
});

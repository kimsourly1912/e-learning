import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { courseExamOnCondition } from "#server/features/courses";
import { closeTryStatement, listTryQuestionsForLearner, saveAnswerStatement } from "#server/features/exams/exams.repository";
import { GRACE_MS } from "#server/features/exams/exams.rules";
import { createTestDb } from "#server/testing/db";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db, Statement } from "#server/utils/db";

// The guarded write statements run alone. The service reads first, so only these prove each condition in the SQL:
// with one removed, a test here fails.

let db: Db;
let client: Client;

const NOW = 1_796_000_000_000;
const DEADLINE = NOW + 600_000;

beforeEach(async () => {
  ({ db, client } = await createTestDb());
  await client.execute(`insert into user (id, name, email, email_verified, created_at, updated_at) values ('u1', 'u1', 'u1@example.com', 1, ${NOW}, ${NOW}), ('u2', 'u2', 'u2@example.com', 1, ${NOW}, ${NOW})`);
  await client.execute(`insert into courses (owner_id, id, slug, title, exam_enabled, created_at, updated_at) values ('u1', 'c1', 'one', 'One', 1, ${NOW}, ${NOW})`);
  await client.execute(`insert into sections (id, course_id, title, created_at, updated_at) values ('s1', 'c1', 'S1', ${NOW}, ${NOW})`);
  await client.execute(`insert into questions (id, course_id, pool, section_id, type, prompt, content_json, answer_key_json, created_at, updated_at) values ('q1', 'c1', 'exam', 's1', 'true_false', 'P', '{}', '{"correct":true}', ${NOW}, ${NOW})`);
  await client.execute(`insert into exam_tries (id, user_id, course_id, try_number, question_count, pass_percent, started_at, deadline_at) values ('t1', 'u1', 'c1', 1, 1, 70, ${NOW}, ${DEADLINE})`);
  await client.execute(`insert into exam_try_questions (try_id, position, question_id, section_id, content_json, answer_key_json) values ('t1', 1, 'q1', 's1', '{"type":"true_false","prompt":"P"}', '{"correct":true}')`);
});

/** 1 when the statement changed exactly one row, 0 when it changed none (the batch guard refused it). */
async function rowsOf(statement: Statement) {
  try {
    await runBatch({ db, steps: [{ statement, expectRows: 1 }] });
  } catch (error) {
    if (isBatchGuardError(error)) return 0;
    throw error;
  }
  return 1;
}

async function save(options: { userId?: string; tryId?: string; position?: number; now?: number } = {}) {
  const { userId = "u1", tryId = "t1", position = 1, now = NOW } = options;
  return rowsOf(saveAnswerStatement({ db, userId, tryId, position, answerJson: '{"type":"true_false","value":true}', graceMs: GRACE_MS, now, courseCondition: (courseId) => courseExamOnCondition({ courseId }) }));
}

describe("saveAnswerStatement", () => {
  it("saves into the caller's open try up to deadline + grace", async () => {
    expect(await save({ now: DEADLINE + GRACE_MS })).toBe(1);
  });

  it("changes nothing after deadline + grace", async () => {
    expect(await save({ now: DEADLINE + GRACE_MS + 1 })).toBe(0);
  });

  it("changes nothing in another learner's try", async () => {
    expect(await save({ userId: "u2" })).toBe(0);
  });

  it("changes nothing in a closed try", async () => {
    await client.execute(`update exam_tries set status = 'failed', closed_at = ${NOW}, closed_by = 'submit', correct_count = 0, score_percent = 0, section_scores_json = '[]'`);
    expect(await save()).toBe(0);
  });

  it("changes nothing once the course's exam is off (M21)", async () => {
    await client.execute("update courses set exam_enabled = 0 where id = 'c1'");
    expect(await save()).toBe(0);
  });

  it("changes nothing at a position the try doesn't have, or in another try", async () => {
    expect(await save({ position: 2 })).toBe(0);
    expect(await save({ tryId: "t2" })).toBe(0);
  });
});

describe("listTryQuestionsForLearner", () => {
  it("reads the learner's own try, and nothing of another learner's", async () => {
    expect(await listTryQuestionsForLearner({ db, userId: "u1", tryId: "t1" })).toHaveLength(1);
    expect(await listTryQuestionsForLearner({ db, userId: "u2", tryId: "t1" })).toEqual([]);
  });
});

describe("closeTryStatement", () => {
  const close = () => closeTryStatement({ db, tryId: "t1", status: "passed", closedBy: "submit", closedAt: NOW, correctCount: 1, scorePercent: 100, sectionScoresJson: "[]" });

  it("closes an open try once; a second close changes nothing", async () => {
    expect(await rowsOf(close())).toBe(1);
    expect(await rowsOf(close())).toBe(0);
  });
});

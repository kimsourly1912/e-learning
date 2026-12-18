import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { Client } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, migrationFiles } from "#server/testing/db";

// The database is the last guard: these constraints hold even if the service had a bug. Raw SQL on purpose.

let client: Client;

const NOW = 1_796_000_000_000;

async function run(sql: string) {
  return client.execute(sql);
}

/** Migration 0016 drops lessons.slug_locked_at; the tests of migrations 0014 and 0015 need the database as it was before. */
let before: string | undefined;

beforeEach(async () => {
  ({ client } = await createTestDb({ before }));
  await run(`insert into courses (id, slug, title, created_at, updated_at) values ('c1', 'one', 'One', ${NOW}, ${NOW}), ('c2', 'two', 'Two', ${NOW}, ${NOW})`);
  await run(`insert into sections (id, course_id, title, created_at, updated_at) values ('s1', 'c1', 'S1', ${NOW}, ${NOW}), ('s2', 'c2', 'S2', ${NOW}, ${NOW})`);
});

let slugCount = 0;

/** Inserts a lesson; `slug` defaults to a new one each call. */
function insertLesson(values: string, slug = `lesson-${++slugCount}`) {
  return run(`insert into lessons (id, course_id, section_id, type, title, duration_seconds, video_source, video_ref, document_body, pdf_key, slug, created_at, updated_at) values (${values}, '${slug}', ${NOW}, ${NOW})`);
}

describe("lessons", () => {
  it("a lesson pointing at another course's section is refused", async () => {
    await expect(insertLesson(`'l1', 'c1', 's2', 'quiz', 'Q', 60, null, null, null, null`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`)).resolves.toBeDefined();
  });

  it("a video lesson without a source is refused", async () => {
    await expect(insertLesson(`'l1', 'c1', 's1', 'video', 'V', 60, null, 'abc', null, null`)).rejects.toThrow(/lessons_video_fields/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'video', 'V', 60, 'youtube', null, null, null`)).rejects.toThrow(/lessons_video_fields/);
  });

  it("only a video lesson carries a video, only a document a body or a PDF", async () => {
    await expect(insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 60, 'youtube', 'abc', null, null`)).rejects.toThrow(/lessons_video_fields/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'document', 'D', 60, null, null, null, null`)).rejects.toThrow(/lessons_document_fields/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, '{}', null`)).rejects.toThrow(/lessons_document_fields/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, 'k.pdf'`)).rejects.toThrow(/lessons_pdf_document_only/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'document', 'D', 60, null, null, '${"a".repeat(100_001)}', null`)).rejects.toThrow(/lessons_document_body_length/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'document', 'D', 60, null, null, '## Markdown, not JSON', null`)).resolves.toBeDefined();
  });

  it("a slug has the URL format and may repeat (decision 0054), and a description has at most 160 characters", async () => {
    for (const slug of ["", "Has-Caps", "-start", "end-", "two--hyphens", "spa ce", "x".repeat(81)]) {
      await expect(insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, slug), slug).rejects.toThrow(/lessons_slug_format/);
    }
    await insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, "intro");
    await expect(insertLesson(`'l2', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, "intro")).resolves.toBeDefined();
    await expect(insertLesson(`'l3', 'c2', 's2', 'quiz', 'Q', 60, null, null, null, null`, "intro")).resolves.toBeDefined();
    await expect(run(`update lessons set description = '${"d".repeat(161)}' where id = 'l1'`)).rejects.toThrow(/lessons_description_length/);
    await run(`update lessons set description = '${"d".repeat(160)}' where id = 'l1'`);
  });

  it("refuses an unknown type or video host, and a zero length", async () => {
    await expect(insertLesson(`'l1', 'c1', 's1', 'game', 'G', 60, null, null, null, null`)).rejects.toThrow(/lessons_type/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'video', 'V', 60, 'dailymotion', 'x', null, null`)).rejects.toThrow(/lessons_video_source/);
    await expect(insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 0, null, null, null, null`)).rejects.toThrow(/lessons_duration_seconds/);
  });

  it("deleting a section deletes its lessons, and deleting a course its sections", async () => {
    await insertLesson(`'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`);
    await run(`delete from courses where id = 'c1'`);
    expect((await run(`select count(*) as n from sections where course_id = 'c1'`)).rows[0]?.n).toBe(0);
    expect((await run(`select count(*) as n from lessons where course_id = 'c1'`)).rows[0]?.n).toBe(0);
  });
});

describe("courses and categories", () => {
  it("a course title of only spaces is refused, like section and lesson titles", async () => {
    await expect(run(`update courses set title = '   ' where id = 'c1'`)).rejects.toThrow(/courses_title_length/);
    await expect(run(`update courses set title = ' Fine ' where id = 'c1'`)).resolves.toBeDefined();
  });

  it("a published course must have a category", async () => {
    await expect(run(`update courses set status = 'published', published_at = ${NOW} where id = 'c1'`)).rejects.toThrow(/courses_published_has_category/);
    await run(`insert into categories (id, name, slug, created_at, updated_at) values ('k1', 'Data', 'data', ${NOW}, ${NOW})`);
    await run(`update courses set status = 'published', published_at = ${NOW}, category_id = 'k1' where id = 'c1'`);
    await expect(run(`update courses set category_id = null where id = 'c1'`)).rejects.toThrow(/courses_published_has_category/);
  });

  it("a category a course uses can't be deleted", async () => {
    await run(`insert into categories (id, name, slug, created_at, updated_at) values ('k1', 'Data', 'data', ${NOW}, ${NOW})`);
    await run(`update courses set category_id = 'k1' where id = 'c1'`);
    await expect(run(`delete from categories where id = 'k1'`)).rejects.toThrow(/FOREIGN KEY/);
  });

  it("category names are unique ignoring case, slugs unique and well formed", async () => {
    await run(`insert into categories (id, name, slug, created_at, updated_at) values ('k1', 'Data', 'data', ${NOW}, ${NOW})`);
    await expect(run(`insert into categories (id, name, slug, created_at, updated_at) values ('k2', 'DATA', 'data-2', ${NOW}, ${NOW})`)).rejects.toThrow(/categories_name_unique/);
    await expect(run(`insert into categories (id, name, slug, created_at, updated_at) values ('k2', 'Other', 'data', ${NOW}, ${NOW})`)).rejects.toThrow(/UNIQUE/);
    for (const slug of ["Data", "da ta", "-data", "data-", "da--ta", ""]) {
      await expect(run(`insert into categories (id, name, slug, created_at, updated_at) values ('k3', 'X${slug}', '${slug}', ${NOW}, ${NOW})`)).rejects.toThrow(/categories_slug_format/);
    }
  });

  it("refuses paid-or-free typos and too few exam questions", async () => {
    await expect(run(`update courses set access_type = 'premium' where id = 'c1'`)).rejects.toThrow(/courses_access_type/);
    await expect(run(`update courses set exam_questions_per_try = 9 where id = 'c1'`)).rejects.toThrow(/courses_exam_questions_per_try/);
    await expect(run(`update courses set status = 'archived' where id = 'c1'`)).rejects.toThrow(/courses_status/);
  });
});

function insertQuestion(values: string) {
  return run(`insert into questions (id, course_id, pool, lesson_id, section_id, type, prompt, content_json, answer_key_json, explanation, created_at, updated_at) values (${values}, ${NOW}, ${NOW})`);
}

describe("questions", () => {
  beforeEach(async () => {
    await insertLesson(`'q1', 'c1', 's1', 'quiz', 'Quiz', 60, null, null, null, null`);
    await insertLesson(`'q2', 'c2', 's2', 'quiz', 'Quiz', 60, null, null, null, null`);
  });

  it("a question pointing at another course's lesson or section is refused", async () => {
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q2', null, 'single', 'P', '{}', '{}', null`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertQuestion(`'x1', 'c1', 'exam', null, 's2', 'single', 'P', '{}', '{}', null`)).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q1', null, 'single', 'P', '{}', '{}', null`)).resolves.toBeDefined();
    await expect(insertQuestion(`'x2', 'c1', 'exam', null, 's1', 'single', 'P', '{}', '{}', null`)).resolves.toBeDefined();
  });

  it("each pool points at exactly its own parent", async () => {
    await expect(insertQuestion(`'x1', 'c1', 'lesson', null, 's1', 'single', 'P', '{}', '{}', null`)).rejects.toThrow(/questions_pool_parent/);
    await expect(insertQuestion(`'x1', 'c1', 'exam', 'q1', null, 'single', 'P', '{}', '{}', null`)).rejects.toThrow(/questions_pool_parent/);
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q1', 's1', 'single', 'P', '{}', '{}', null`)).rejects.toThrow(/questions_pool_parent/);
    await expect(insertQuestion(`'x1', 'c1', 'quiz', 'q1', null, 'single', 'P', '{}', '{}', null`)).rejects.toThrow(/questions_pool/);
  });

  it("refuses an unknown type, a blank prompt, invalid JSON and an explanation on an exam question", async () => {
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q1', null, 'essay', 'P', '{}', '{}', null`)).rejects.toThrow(/questions_type/);
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q1', null, 'single', '  ', '{}', '{}', null`)).rejects.toThrow(/questions_prompt_length/);
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q1', null, 'single', 'P', '{', '{}', null`)).rejects.toThrow(/questions_content_json/);
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q1', null, 'single', 'P', '{}', 'nope', null`)).rejects.toThrow(/questions_answer_key_json/);
    await expect(insertQuestion(`'x1', 'c1', 'exam', null, 's1', 'single', 'P', '{}', '{}', 'Why'`)).rejects.toThrow(/questions_exam_no_explanation/);
    await expect(insertQuestion(`'x1', 'c1', 'lesson', 'q1', null, 'single', 'P', '{}', '{}', 'Why'`)).resolves.toBeDefined();
  });

  it("deleting a draft course deletes its sections, lessons and questions", async () => {
    await insertQuestion(`'x1', 'c1', 'lesson', 'q1', null, 'single', 'P', '{}', '{}', null`);
    await insertQuestion(`'x2', 'c1', 'exam', null, 's1', 'single', 'P', '{}', '{}', null`);
    await run(`delete from courses where id = 'c1'`);
    const left = await run(`select id from questions`);
    expect(left.rows).toEqual([]);
  });
});

describe("migration 0015 (slugs are hidden and free)", () => {
  beforeAll(() => {
    before = "0016_";
  });
  afterAll(() => {
    before = undefined;
  });

  it("slugs are hidden and free: they change after publish and may repeat (migration 0015, decision 0054)", async () => {
    const gone = await run(
      `select name from sqlite_master where name in ('courses_slug_locked', 'lessons_slug_locked', 'courses_slug_unique', 'lessons_course_slug_unique')`,
    );
    expect(gone.rows).toEqual([]);
    await run(`insert into categories (id, name, slug, created_at, updated_at) values ('k1', 'Data', 'data', ${NOW}, ${NOW})`);
    await run(`update courses set status = 'published', published_at = ${NOW}, category_id = 'k1' where id = 'c1'`);
    await run(`update courses set slug = 'moved' where id = 'c1'`);
    await run(`update courses set slug = 'moved' where id = 'c2'`);
    await insertLesson(`'same1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, "same");
    await insertLesson(`'same2', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, "same");
    await run(`update lessons set slug_locked_at = ${NOW} where id = 'same1'`);
    await run(`update lessons set slug = 'moved' where course_id = 'c1'`);
    expect((await run(`select distinct slug from courses`)).rows.map((row) => row.slug)).toEqual(["moved"]);
    // The format CHECK still holds.
    await expect(run(`update courses set slug = 'Not A Slug' where id = 'c1'`)).rejects.toThrow(/CHECK constraint failed/);
  });
});

describe("migration 0014 (lesson slugs of published courses lock at deploy)", () => {
  beforeAll(() => {
    before = "0016_";
  });
  afterAll(() => {
    before = undefined;
  });

  it("locks live lessons of published courses only, keeps an existing lock and is safe to run again", async () => {
    const migration = readFileSync(migrationFiles().find((file) => basename(file).startsWith("0014_"))!, "utf8");
    await run(`insert into categories (id, name, slug, created_at, updated_at) values ('k1', 'Data', 'data', ${NOW}, ${NOW})`);
    await run(`update courses set category_id = 'k1', status = 'published', published_at = ${NOW} where id = 'c1'`);
    await insertLesson(`'live', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`);
    await insertLesson(`'kept', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`);
    await run(`update lessons set slug_locked_at = 5 where id = 'kept'`);
    await insertLesson(`'gone', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`);
    await run(`update lessons set removed_at = ${NOW} where id = 'gone'`);
    await insertLesson(`'draft', 'c2', 's2', 'quiz', 'Q', 60, null, null, null, null`);

    const before = Date.now();
    await client.executeMultiple(migration);
    await client.executeMultiple(migration);
    const rows = (await run(`select id, slug_locked_at as lockedAt from lessons order by id`)).rows;
    const lockedAt = Object.fromEntries(rows.map((row) => [row.id, row.lockedAt]));
    expect(lockedAt).toMatchObject({ kept: 5, gone: null, draft: null });
    expect(Number(lockedAt.live)).toBeGreaterThanOrEqual(before - 1000);
    expect(Number(lockedAt.live)).toBeLessThanOrEqual(Date.now() + 1000);
  });
});

describe("migration 0016 (lessons.slug_locked_at is dropped)", () => {
  it("leaves no slug_locked_at column and keeps the lessons", async () => {
    await insertLesson(`'kept', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`);
    const columns = (await run(`select name from pragma_table_info('lessons')`)).rows.map((row) => row.name);
    expect(columns).not.toContain("slug_locked_at");
    expect(columns).toContain("slug");
    expect((await run(`select id from lessons`)).rows.map((row) => row.id)).toEqual(["kept"]);
  });
});

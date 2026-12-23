import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "#server/testing/db";

// The database is the last guard: these constraints hold even if the service had a bug. Raw SQL on purpose.

let client: Client;

const NOW = 1_796_000_000_000;

async function run(sql: string) {
  return client.execute(sql);
}

beforeEach(async () => {
  ({ client } = await createTestDb());
  await run(`insert into user (id, name, email, created_at, updated_at) values ('u1', 'u1', 'u1@example.com', ${NOW}, ${NOW})`);
  await run(`insert into courses (owner_id, id, slug, title, created_at, updated_at) values ('u1', 'c1', 'one', 'One', ${NOW}, ${NOW}), ('u1', 'c2', 'two', 'Two', ${NOW}, ${NOW})`);
  await run(`insert into sections (id, course_id, title, created_at, updated_at) values ('s1', 'c1', 'S1', ${NOW}, ${NOW}), ('s2', 'c2', 'S2', ${NOW}, ${NOW})`);
});

describe("a takedown (M28)", () => {
  const takeDown = (values: string) => run(`update courses set ${values} where id = 'c1'`);

  it("has a time, a reason and an admin together, or none of them", async () => {
    for (const values of [`taken_down_at = ${NOW}`, "takedown_reason = 'Copied'", "taken_down_by = 'admin'", `taken_down_at = ${NOW}, taken_down_by = 'admin'`, `taken_down_at = ${NOW}, takedown_reason = 'Copied'`]) {
      await expect(takeDown(values), values).rejects.toThrow(/courses_takedown/);
    }
    await takeDown(`taken_down_at = ${NOW}, takedown_reason = 'Copied', taken_down_by = 'admin'`);
    await expect(takeDown("takedown_reason = null")).rejects.toThrow(/courses_takedown/);
    await takeDown("taken_down_at = null, takedown_reason = null, taken_down_by = null");
  });

  it("has a reason of 1 to 500 characters", async () => {
    const withReason = (reason: string) => takeDown(`taken_down_at = ${NOW}, takedown_reason = '${reason}', taken_down_by = 'admin'`);
    for (const reason of ["", "  ", "x".repeat(501)]) await expect(withReason(reason)).rejects.toThrow(/courses_takedown/);
    await withReason("x".repeat(500));
  });
});

let slugCount = 0;

interface InsertLessonOptions {
  values: string;
  slug?: string;
}

/** Inserts a lesson; `slug` defaults to a new one each call. */
function insertLesson(options: InsertLessonOptions) {
  const { values, slug = `lesson-${++slugCount}` } = options;
  return run(`insert into lessons (id, course_id, section_id, type, title, duration_seconds, video_source, video_ref, document_body, pdf_key, slug, created_at, updated_at) values (${values}, '${slug}', ${NOW}, ${NOW})`);
}

describe("lessons", () => {
  it("a lesson pointing at another course's section is refused", async () => {
    await expect(insertLesson({ values: `'l1', 'c1', 's2', 'quiz', 'Q', 60, null, null, null, null` })).rejects.toThrow(/FOREIGN KEY/);
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null` })).resolves.toBeDefined();
  });

  it("a video lesson without a source is refused", async () => {
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'video', 'V', 60, null, 'abc', null, null` })).rejects.toThrow(/lessons_video_fields/);
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'video', 'V', 60, 'youtube', null, null, null` })).rejects.toThrow(/lessons_video_fields/);
  });

  it("only a video lesson carries a video, only a document a body or a PDF", async () => {
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 60, 'youtube', 'abc', null, null` })).rejects.toThrow(/lessons_video_fields/);
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'document', 'D', 60, null, null, null, null` })).rejects.toThrow(/lessons_document_fields/);
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, '{}', null` })).rejects.toThrow(/lessons_document_fields/);
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, 'k.pdf'` })).rejects.toThrow(/lessons_pdf_document_only/);
    await expect(insertLesson({
      values: `'l1', 'c1', 's1', 'document', 'D', 60, null, null, '${"a".repeat(100_001)}', null`,
    })).rejects.toThrow(/lessons_document_body_length/);
    await expect(insertLesson({
      values: `'l1', 'c1', 's1', 'document', 'D', 60, null, null, '## Markdown, not JSON', null`,
    })).resolves.toBeDefined();
  });

  it("a slug has the URL format and may repeat (decision 0054), and a description has at most 160 characters", async () => {
    for (const slug of ["", "Has-Caps", "-start", "end-", "two--hyphens", "spa ce", "x".repeat(81)]) {
      await expect(insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, slug }), slug).rejects.toThrow(/lessons_slug_format/);
    }
    await insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, slug: "intro" });
    await expect(insertLesson({ values: `'l2', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, slug: "intro" })).resolves.toBeDefined();
    await expect(insertLesson({ values: `'l3', 'c2', 's2', 'quiz', 'Q', 60, null, null, null, null`, slug: "intro" })).resolves.toBeDefined();
    await expect(run(`update lessons set description = '${"d".repeat(161)}' where id = 'l1'`)).rejects.toThrow(/lessons_description_length/);
    await run(`update lessons set description = '${"d".repeat(160)}' where id = 'l1'`);
  });

  it("refuses an unknown type or video host, and a zero length", async () => {
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'game', 'G', 60, null, null, null, null` })).rejects.toThrow(/lessons_type/);
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'video', 'V', 60, 'dailymotion', 'x', null, null` })).rejects.toThrow(/lessons_video_source/);
    await expect(insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 0, null, null, null, null` })).rejects.toThrow(/lessons_duration_seconds/);
  });

  it("deleting a section deletes its lessons, and deleting a course its sections", async () => {
    await insertLesson({ values: `'l1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null` });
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
    await insertLesson({ values: `'q1', 'c1', 's1', 'quiz', 'Quiz', 60, null, null, null, null` });
    await insertLesson({ values: `'q2', 'c2', 's2', 'quiz', 'Quiz', 60, null, null, null, null` });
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

  it("slugs are hidden and free: they change after publish and may repeat (migration 0015, decision 0054)", async () => {
    const gone = await run(
      `select name from sqlite_master where name in ('courses_slug_locked', 'lessons_slug_locked', 'courses_slug_unique', 'lessons_course_slug_unique')`,
    );
    expect(gone.rows).toEqual([]);
    await run(`insert into categories (id, name, slug, created_at, updated_at) values ('k1', 'Data', 'data', ${NOW}, ${NOW})`);
    await run(`update courses set status = 'published', published_at = ${NOW}, category_id = 'k1' where id = 'c1'`);
    await run(`update courses set slug = 'moved' where id = 'c1'`);
    await run(`update courses set slug = 'moved' where id = 'c2'`);
    await insertLesson({ values: `'same1', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, slug: "same" });
    await insertLesson({ values: `'same2', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null`, slug: "same" });
    await run(`update lessons set slug = 'moved' where course_id = 'c1'`);
    expect((await run(`select distinct slug from courses`)).rows.map((row) => row.slug)).toEqual(["moved"]);
    // The format CHECK still holds.
    await expect(run(`update courses set slug = 'Not A Slug' where id = 'c1'`)).rejects.toThrow(/CHECK constraint failed/);
  });
});

describe("a draft's version counts every edit (triggers, migration 0022, decision 0072)", () => {
  const lesson = (id: string) => insertLesson({ values: `'${id}', 'c1', 's1', 'quiz', 'Q', 60, null, null, null, null` });
  const question = (id: string) => run(`insert into questions (id, course_id, pool, section_id, type, prompt, content_json, answer_key_json, created_at, updated_at) values ('${id}', 'c1', 'exam', 's1', 'true_false', 'P', '{}', '{}', ${NOW}, ${NOW})`);
  const section = (id: string) => run(`insert into sections (id, course_id, title, created_at, updated_at) values ('${id}', 'c1', 'S', ${NOW}, ${NOW})`);

  async function courseRow(id = "c1") {
    const { rows } = await run(`select version, updated_at from courses where id = '${id}'`);
    return { version: Number(rows[0]!.version), updatedAt: Number(rows[0]!.updated_at) };
  }

  /** Runs one write and says how far it moved the course's version. */
  async function movedBy(write: () => Promise<unknown>) {
    const before = await courseRow();
    await write();
    return (await courseRow()).version - before.version;
  }

  const GROUPS = [
    { table: "sections", insert: section, change: "title = 'New'" },
    { table: "lessons", insert: lesson, change: "sort_order = 5" },
    { table: "questions", insert: question, change: "prompt = 'New'" },
  ] as const;

  it.each(GROUPS)("$table: an insert, an update and a delete each move it by one, and updated_at with it", async ({ table, insert, change }) => {
    expect(await movedBy(() => insert("x1"))).toBe(1);
    await run(`update courses set updated_at = ${NOW} where id = 'c1'`);
    expect(await movedBy(() => run(`update ${table} set ${change} where id = 'x1'`))).toBe(1);
    expect((await courseRow()).updatedAt).not.toBe(NOW);
    expect(await movedBy(() => run(`delete from ${table} where id = 'x1'`))).toBe(1);
    // The other draft stays.
    expect((await courseRow("c2")).version).toBe(2);
  });

  it.each(["published", "unpublished"])("a %s course never moves: publishing an update writes its live rows", async (status) => {
    await run(`insert into categories (id, slug, name, created_at, updated_at) values ('cat', 'cat', 'Cat', ${NOW}, ${NOW})`);
    await run(`update courses set status = '${status}', category_id = 'cat', published_at = ${NOW} where id = 'c1'`);
    for (const { table, insert, change } of GROUPS) {
      expect(await movedBy(() => insert("x1")), `${table} insert`).toBe(0);
      expect(await movedBy(() => run(`update ${table} set ${change} where id = 'x1'`)), `${table} update`).toBe(0);
      expect(await movedBy(() => run(`delete from ${table} where id = 'x1'`)), `${table} delete`).toBe(0);
    }
  });

  it("a draft with content can still be deleted: the cascade's triggers find no course row", async () => {
    await lesson("x1");
    await question("x2");
    await run("delete from courses where id = 'c1'");
    expect((await run("select id from courses")).rows).toHaveLength(1);
    expect((await run("select id from questions")).rows).toHaveLength(0);
  });
});

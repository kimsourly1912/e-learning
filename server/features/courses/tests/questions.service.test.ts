import type { Client } from "@libsql/client";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { QuestionInput } from "#shared/questions";
import { auditEvents } from "#server/db/schema/audit";
import { questions } from "#server/db/schema/courses";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { createLesson, removeLesson } from "#server/features/courses/lessons.service";
import {
  createQuestion,
  getExamPool,
  getLessonQuiz,
  removeQuestion,
  reorderQuestions,
  updateQuestion,
} from "#server/features/courses/questions.service";
import { createSection, removeSection } from "#server/features/courses/sections.service";
import { authorContext, buildCourse, errorOf, singleChoice } from "./fixtures";

let db: Db;
let client: Client;

beforeEach(async () => {
  ({ db, client } = await createAuthorTestDb());
});

const MISSING = "0190a000-0000-7000-8000-000000000000";

interface QuizLessonOptions {
  sectionId: string;
  title?: string;
}

async function quizLesson(options: QuizLessonOptions) {
  const { sectionId, title = "Check" } = options;
  return createLesson({ ...authorContext(db), input: { type: "quiz", sectionId, title, durationSeconds: 120 } });
}

/** One question of each of the 6 types, in the author's shape. */
const ALL_TYPES: QuestionInput[] = [
  singleChoice({ n: 1, explanation: "Only yes." }),
  { type: "multi", prompt: "Pick the primes", explanation: null, choices: [{ text: "2", correct: true }, { text: "3", correct: true }, { text: "4", correct: false }] },
  { type: "true_false", prompt: "SQL is a language", explanation: "It is.", correct: true },
  { type: "fill_blank", prompt: "SELECT * ___ users", explanation: null, acceptedAnswers: ["FROM"] },
  { type: "matching", prompt: "Match", explanation: null, pairs: [{ left: "A", right: "1" }, { left: "B", right: "2" }, { left: "C", right: "3" }] },
  { type: "ordering", prompt: "Order", explanation: null, items: ["First", "Second", "Third", "Fourth"] },
];

describe("lesson quiz questions", () => {
  it("writes all 6 types and reads them back as written, answers kept apart from content", async () => {
    const context = authorContext(db);
    const { sectionId } = await buildCourse({ db });
    const quiz = await quizLesson({ sectionId });
    for (const question of ALL_TYPES) await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question } });

    const view = await getLessonQuiz({ db, actorId: "author-1", lessonId: quiz.id });
    expect(view.questions.map((question) => question.question)).toEqual(ALL_TYPES);
    expect(view.questions.every((question) => question.pool === "lesson" && question.lessonId === quiz.id && question.sectionId === null)).toBe(true);

    const rows = await db.select().from(questions).all();
    for (const row of rows) {
      expect(row.contentJson).not.toMatch(/correct|accepted|order|pairs/);
      expect(row.contentJson).not.toContain("FROM");
    }
  });

  it("only a live quiz lesson takes questions", async () => {
    const context = authorContext(db);
    const { videoId, sectionId } = await buildCourse({ db });
    const notQuiz = await errorOf(createQuestion({ ...context, input: { pool: "lesson", lessonId: videoId, question: singleChoice() } }));
    expect(notQuiz).toMatchObject({ code: "LESSON_NOT_QUIZ", status: 400 });
    const missing = await errorOf(createQuestion({ ...context, input: { pool: "lesson", lessonId: MISSING, question: singleChoice() } }));
    expect(missing).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });

    const quiz = await quizLesson({ sectionId });
    await removeLesson({ ...context, input: { id: quiz.id, expectedVersion: 1 } });
    const removed = await errorOf(createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } }));
    expect(removed).toMatchObject({ code: "LESSON_NOT_FOUND" });
  });

  it("a stale version gets 409 VERSION_CONFLICT; the type may change", async () => {
    const context = authorContext(db);
    const { sectionId } = await buildCourse({ db });
    const quiz = await quizLesson({ sectionId });
    const created = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });
    const asTrueFalse: QuestionInput = { type: "true_false", prompt: "Is it?", explanation: null, correct: false };
    const updated = await updateQuestion({ ...context, input: { id: created.id, expectedVersion: 1, question: asTrueFalse } });
    expect(updated).toMatchObject({ version: 2, question: asTrueFalse });

    const stale = await errorOf(updateQuestion({ ...context, input: { id: created.id, expectedVersion: 1, question: singleChoice() } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT", status: 409, data: { currentVersion: 2 } });
    const withSection = await errorOf(updateQuestion({ ...context, input: { id: created.id, expectedVersion: 2, question: asTrueFalse, sectionId } }));
    expect(withSection).toMatchObject({ code: "QUESTION_FIELDS_DONT_FIT" });
  });

  it("reorders with the lesson version and the exact live list", async () => {
    const context = authorContext(db);
    const { sectionId } = await buildCourse({ db });
    const quiz = await quizLesson({ sectionId });
    const ids: string[] = [];
    for (const n of [1, 2, 3]) ids.push((await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({
      n,
    }) } })).id);
    const [a, b, c] = ids as [string, string, string];

    const reordered = await reorderQuestions({ ...context, input: { lessonId: quiz.id, expectedVersion: 1, questionIds: [c, a, b] } });
    expect(reordered.questions.map((question) => question.id)).toEqual([c, a, b]);
    expect(reordered.lessonVersion).toBe(2);

    const stale = await errorOf(reorderQuestions({ ...context, input: { lessonId: quiz.id, expectedVersion: 1, questionIds: [a, b, c] } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT" });
    for (const questionIds of [[a, b], [a, a, b], [a, b, c, MISSING]]) {
      expect(await errorOf(reorderQuestions({ ...context, input: { lessonId: quiz.id, expectedVersion: 2, questionIds } }))).toMatchObject({ code: "VERSION_CONFLICT" });
    }
  });

  it("removes by deleting while unused, and soft-removes once an exam try (stand-in) refers to it", async () => {
    const context = authorContext(db);
    const { sectionId } = await buildCourse({ db });
    const quiz = await quizLesson({ sectionId });
    const first = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({
      n: 1,
    }) } });
    const second = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({
      n: 2,
    }) } });

    await removeQuestion({ ...context, input: { id: first.id, expectedVersion: 1 } });
    expect(await db.select().from(questions).where(eq(questions.id, first.id)).all()).toEqual([]);

    // Stands in for exam_try_questions (M10): a restrict key on questions.
    await client.execute("create table try_ref (question_id text not null references questions(id) on delete restrict)");
    await client.execute({ sql: "insert into try_ref (question_id) values (?)", args: [second.id] });
    await removeQuestion({ ...context, input: { id: second.id, expectedVersion: 1 } });
    const [row] = await db.select().from(questions).where(eq(questions.id, second.id)).all();
    expect(row?.removedAt).not.toBeNull();
    expect((await getLessonQuiz({ db, actorId: "author-1", lessonId: quiz.id })).questions).toEqual([]);
    const modes = (await db.select().from(auditEvents).where(eq(auditEvents.action, "question.remove")).all()).map((event) => JSON.parse(event.metadataJson).mode);
    expect(modes).toEqual(["deleted", "removed"]);

    const gone = await errorOf(removeQuestion({ ...context, input: { id: second.id, expectedVersion: 2 } }));
    expect(gone).toMatchObject({ code: "QUESTION_NOT_FOUND", status: 404 });
  });

  it("deleting the quiz lesson deletes its questions", async () => {
    const context = authorContext(db);
    const { sectionId } = await buildCourse({ db });
    const quiz = await quizLesson({ sectionId });
    await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });
    await removeLesson({ ...context, input: { id: quiz.id, expectedVersion: 1 } });
    expect(await db.select().from(questions).all()).toEqual([]);
  });
});

describe("exam pool questions", () => {
  it("each exam question is tied to a live section of the course and has no explanation", async () => {
    const context = authorContext(db);
    const { courseId, sectionId } = await buildCourse({ db });
    const created = await createQuestion({ ...context, input: { pool: "exam", sectionId, question: singleChoice() } });
    expect(created).toMatchObject({ pool: "exam", sectionId, lessonId: null });

    const explained = await errorOf(createQuestion({ ...context, input: { pool: "exam", sectionId, question: singleChoice({
      n: 2,
      explanation: "No.",
    }) } }));
    expect(explained).toMatchObject({ code: "QUESTION_FIELDS_DONT_FIT", status: 400 });
    // An empty explanation is no explanation.
    await createQuestion({ ...context, input: { pool: "exam", sectionId, question: singleChoice({ n: 3, explanation: "" }) } });

    const missing = await errorOf(createQuestion({ ...context, input: { pool: "exam", sectionId: MISSING, question: singleChoice() } }));
    expect(missing).toMatchObject({ code: "SECTION_NOT_FOUND" });

    const pool = await getExamPool({ db, actorId: "author-1", courseId });
    expect(pool).toMatchObject({ size: 2, minimum: 40, examQuestionsPerTry: 20, minimumEnforced: false });
    expect(pool.sections[0]?.questions.map((question) => question.id)[0]).toBe(created.id);
  });

  it("moves an exam question to another live section of the same course only", async () => {
    const context = authorContext(db);
    const { courseId, sectionId } = await buildCourse({ db });
    const withSecond = await createSection({ ...context, input: { courseId, title: "Second" } });
    const second = withSecond.sections[1]!;
    const other = await buildCourse({ db, title: "other-course" });
    const created = await createQuestion({ ...context, input: { pool: "exam", sectionId, question: singleChoice() } });

    const moved = await updateQuestion({ ...context, input: { id: created.id, expectedVersion: 1, question: singleChoice(), sectionId: second.id } });
    expect(moved.sectionId).toBe(second.id);
    const foreign = await errorOf(updateQuestion({ ...context, input: { id: created.id, expectedVersion: 2, question: singleChoice(), sectionId: other.sectionId } }));
    expect(foreign).toMatchObject({ code: "SECTION_NOT_FOUND" });

    await removeSection({ ...context, input: { id: sectionId, expectedVersion: 1 } });
    const intoRemoved = await errorOf(updateQuestion({ ...context, input: { id: created.id, expectedVersion: 2, question: singleChoice(), sectionId } }));
    expect(intoRemoved).toMatchObject({ code: "SECTION_NOT_FOUND" });
  });

  it("a question whose section was removed is not found", async () => {
    const context = authorContext(db);
    const { courseId, sectionId } = await buildCourse({ db });
    await createSection({ ...context, input: { courseId, title: "Keep" } });
    const created = await createQuestion({ ...context, input: { pool: "exam", sectionId, question: singleChoice() } });
    await client.execute({ sql: "update sections set removed_at = 1 where id = ?", args: [sectionId] });
    expect(await errorOf(updateQuestion({ ...context, input: { id: created.id, expectedVersion: 1, question: singleChoice() } }))).toMatchObject({ code: "QUESTION_NOT_FOUND" });
  });
});

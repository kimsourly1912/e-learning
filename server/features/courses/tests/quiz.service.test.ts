import { beforeEach, describe, expect, it } from "vitest";
import { quizQuestionSchema, quizViewSchema } from "#shared/contracts/quiz";
import { QUIZ_QUESTIONS_MAX } from "#shared/quizzes";
import { createLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { getQuizQuestions, gradeQuizAnswers } from "#server/features/courses/quiz.service";
import { addAllTypesQuiz, ALL_TYPE_QUESTIONS, AUTHOR } from "#server/features/progress/tests/fixtures";
import { quizAnswers } from "#server/features/progress/tests/quiz-answers";
import { getQuiz } from "#server/features/progress/quiz.service";
import { createAuthorTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { authorContext, buildCourse, errorOf, singleChoice } from "./fixtures";

// What a learner gets of a quiz (plan M9): content only, shuffled on every read, never an answer, an explanation
// or the author's order of choices.

let db: Db;
let quizId: string;
let sectionId: string;

const reverse = <T>(items: readonly T[]) => [...items].reverse();
const keep = <T>(items: readonly T[]) => [...items];

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  ({ sectionId } = await buildCourse({ db, title: "quiz-payload" }));
  quizId = await addAllTypesQuiz({ db, sectionId });
});

/** Every key at any depth of a JSON value. */
function allKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(allKeys);
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, inner]) => [key, ...allKeys(inner)]);
  return [];
}

describe("the learner's quiz payload", () => {
  it("holds only the contract's fields: no answer key, explanation or correct flag anywhere", async () => {
    // The course is a draft, so the author's preview reads it; a learner gets the same payload (quiz.scenarios.ts).
    const view = await getQuiz({ db, actor: AUTHOR, lessonId: quizId });
    expect(Object.keys(view).sort()).toEqual(Object.keys(quizViewSchema.entries).sort());
    for (const question of view.questions) {
      const schema = quizQuestionSchema.options.find((option) => option.entries.type.literal === question.type)!;
      expect(Object.keys(question).sort()).toEqual(Object.keys(schema.entries).sort());
    }
    const keys = new Set(allKeys(view));
    for (const forbidden of ["correct", "accepted", "pairs", "order", "explanation", "answerKeyJson", "answer_key_json", "sortOrder", "contentJson"]) {
      expect(keys.has(forbidden)).toBe(false);
    }
    // No accepted answer, right-column partner or explanation text either.
    const text = JSON.stringify(view);
    for (const question of ALL_TYPE_QUESTIONS) if (question.explanation) expect(text).not.toContain(question.explanation);
    expect(text).not.toContain("primary\"");
  });

  it("shuffles choices, columns and items on every read", async () => {
    const asStored = await getQuizQuestions({ db, lessonId: quizId, shuffle: keep });
    const shuffledView = await getQuizQuestions({ db, lessonId: quizId, shuffle: reverse });
    const pick = (questions: typeof asStored, type: string) => questions.find((question) => question.type === type)!;
    const single = pick(asStored, "single");
    expect(single.type === "single" && single.choices.map((choice) => choice.text)).toEqual(["SELECT", "DROP", "GRANT"]);
    const reversed = pick(shuffledView, "single");
    expect(reversed.type === "single" && reversed.choices.map((choice) => choice.text)).toEqual(["GRANT", "DROP", "SELECT"]);
    const matching = pick(shuffledView, "matching");
    const storedMatching = pick(asStored, "matching");
    expect(matching.type === "matching" && storedMatching.type === "matching" && matching.right).toEqual(storedMatching.type === "matching" ? reverse(storedMatching.right) : []);
    const ordering = pick(shuffledView, "ordering");
    const storedOrdering = pick(asStored, "ordering");
    expect(ordering.type === "ordering" && storedOrdering.type === "ordering" && ordering.items).toEqual(storedOrdering.type === "ordering" ? reverse(storedOrdering.items) : []);
    // The real shuffle is used when none is passed (crypto); its choices still hold the same ids.
    const real = pick(await getQuizQuestions({ db, lessonId: quizId }), "single");
    expect(real.type === "single" && real.choices.map((choice) => choice.id).sort()).toEqual(single.type === "single" ? single.choices.map((choice) => choice.id).sort() : []);
  });

  it("choice ids are random tokens, not positions", async () => {
    const [single] = await getQuizQuestions({ db, lessonId: quizId, shuffle: keep });
    expect(single?.type === "single" && single.choices.every((choice) => /^c[0-9a-z]{10}$/.test(choice.id))).toBe(true);
  });
});

describe("grading against live questions", () => {
  it("grades all or nothing and reports changed for answers that don't cover the live quiz", async () => {
    const answers = await quizAnswers({ db, lessonId: quizId, wrong: [1] });
    const grade = await gradeQuizAnswers({ db, lessonId: quizId, answers });
    expect(grade).toMatchObject({ changed: false, correctCount: 5, questionCount: 6 });
    // In quiz order whatever order the answers came in.
    const backwards = await gradeQuizAnswers({ db, lessonId: quizId, answers: reverse(answers) });
    expect(backwards.changed === false && backwards.results.map((result) => result.questionId)).toEqual(answers.map((entry) => entry.questionId));
    expect(await gradeQuizAnswers({ db, lessonId: quizId, answers: answers.map((entry, index) => (index === 0 ? { ...entry, version: entry.version + 1 } : entry)) })).toEqual({ changed: true });
    expect(await gradeQuizAnswers({ db, lessonId: quizId, answers: answers.slice(1) })).toEqual({ changed: true });
  });
});

describe("quiz size", () => {
  it(`a quiz holds at most ${QUIZ_QUESTIONS_MAX} questions`, async () => {
    const context = authorContext(db);
    const lesson = await createLesson({ ...context, input: { type: "quiz", sectionId, title: "Big", durationSeconds: 60 } });
    for (let n = 1; n <= QUIZ_QUESTIONS_MAX; n += 1) await createQuestion({ ...context, input: { pool: "lesson", lessonId: lesson.id, question: singleChoice({
      n,
    }) } });
    expect(await errorOf(createQuestion({ ...context, input: { pool: "lesson", lessonId: lesson.id, question: singleChoice({
      n: 0,
    }) } }))).toMatchObject({ code: "QUIZ_FULL", status: 409 });
  }, 30_000);
});

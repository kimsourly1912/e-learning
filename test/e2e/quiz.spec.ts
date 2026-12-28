import type { Locator, Page } from "@playwright/test";
import { publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { closeLessonList, openLessonList } from "./lesson-helpers";

// M9's "done when" on the built Worker: a learner fails and then passes a quiz with all six question types, and the
// lesson ticks. The quiz payload holds no answers; the result shows right or wrong and the explanations only.

const HOST = "http://127.0.0.1:8787";

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

interface SignInOptions {
  page: Page;
  email: string;
  password: string;
}

async function signIn(options: SignInOptions) {
  const { page, email, password } = options;
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

interface PublishQuizCourseOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
  suffix: string;
}

/** A published course whose only lesson is a quiz with one question of each type, built through the author API. */
async function publishQuizCourse(options: PublishQuizCourseOptions) {
  const { page, goto, suffix } = options;
  const email = `quiz-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs({ page, origin: HOST });

  grantAdmin({ email });
  const category = await rpc.category.create({ name: `Quizzes ${suffix}`, slug: `quizzes-${suffix}` });
  const title = `Quiz course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Basics" });
  const sectionId = course.sections[0]?.id ?? "";
  const quiz = await rpc.lesson.create({ type: "quiz", sectionId, title: "Check your SQL", durationSeconds: 300 });
  const questions = [
    { type: "single" as const, prompt: "Which keyword reads rows?", explanation: "SELECT reads rows.", choices: [{ text: "SELECT", correct: true }, { text: "DROP", correct: false }, { text: "GRANT", correct: false }] },
    { type: "multi" as const, prompt: "Which are SQL clauses?", explanation: "WHERE and ORDER BY are clauses.", choices: [{ text: "WHERE", correct: true }, { text: "ORDER BY", correct: true }, { text: "PRINT", correct: false }] },
    { type: "true_false" as const, prompt: "A primary key may repeat.", explanation: "A primary key is unique.", correct: false },
    { type: "fill_blank" as const, prompt: "The key that names a row is the ___ key.", explanation: "It is the primary key.", acceptedAnswers: ["primary"] },
    { type: "matching" as const, prompt: "Match each command to its job.", explanation: "Insert adds, delete removes, update changes.", pairs: [{ left: "INSERT", right: "adds rows" }, { left: "DELETE", right: "removes rows" }, { left: "UPDATE", right: "changes rows" }] },
    { type: "ordering" as const, prompt: "Order the clauses of a query.", explanation: "SELECT comes first, then FROM, then WHERE.", items: ["SELECT", "FROM", "WHERE"] },
  ];
  for (const question of questions) await rpc.question.create({ pool: "lesson", lessonId: quiz.id, question });

  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true });
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  // Each question moved the draft's version on.
  course = await rpc.course.get({ id: course.id });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { courseId: course.id, quizId: quiz.id };
}

interface PutInOrderOptions {
  question: Locator;
  target: string[];
}

/** Moves the ordering items, with the up buttons, into `target` order. */
async function putInOrder(options: PutInOrderOptions) {
  const { question, target } = options;
  for (let position = 0; position < target.length; position += 1) {
    const texts = await question.getByTestId("ordering-item").allInnerTexts();
    const current = texts.findIndex((text) => text.includes(target[position]!));
    for (let step = current; step > position; step -= 1) {
      await question.getByRole("button", { name: `Move ${target[position]} up` }).click();
    }
  }
  const after = await question.getByTestId("ordering-item").allInnerTexts();
  expect(after.map((text) => target.find((item) => text.includes(item)))).toEqual(target);
}

interface ChooseMatchOptions {
  page: Page;
  question: Locator;
  left: string;
  right: string;
}

async function chooseMatch(options: ChooseMatchOptions) {
  const { page, question, left, right } = options;
  await question.getByRole("combobox", { name: `Match for ${left}` }).click();
  await page.getByRole("option", { name: right, exact: true }).click();
}

test("done when: a learner fails, then passes a quiz with all six question types, and the lesson ticks", async ({ page, goto, browser }) => {
  test.setTimeout(150_000);
  const suffix = `q${Date.now().toString(36)}`;
  const course = await publishQuizCourse({ page, goto, suffix });
  const email = `quiz-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });

  const context = await browser.newContext();
  const learner = await context.newPage();
  const problems = collectProblems(learner);
  const quizPayloads: string[] = [];
  learner.on("response", async (response) => {
    if (response.url().endsWith("/rpc/quiz/get")) quizPayloads.push(await response.text());
  });

  const lessonPath = publicLessonPath({ courseId: course.courseId, lessonId: course.quizId });
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(lessonPath)}`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === lessonPath);
  await expect((await openLessonList(learner)).getByTestId("course-percent")).toContainText("0 of 1 done");
  await closeLessonList(learner);
  const question = (n: number) => learner.getByTestId(`quiz-question-${n}`);
  await expect(question(6)).toBeVisible();

  // The payload has the texts but no answers or explanations.
  await expect.poll(() => quizPayloads.length).toBe(1);
  for (const leak of ["\"correct\"", "\"accepted\"", "\"pairs\"", "\"order\"", "explanation", "SELECT reads rows."]) {
    expect(quizPayloads[0]).not.toContain(leak);
  }

  // Try 1: single right, multi partly right (one of two), true/false right, ordering wrong, fill and matching
  // blank (an ordering list on screen is always an answer). 2 of 6: not passed.
  await question(1).getByRole("radio", { name: "SELECT" }).click();
  await question(2).getByRole("checkbox", { name: "WHERE" }).click();
  await question(3).getByRole("radio", { name: "False" }).click();
  await putInOrder({ question: question(6), target: ["WHERE", "FROM", "SELECT"] });
  await learner.getByTestId("quiz-submit").click();
  await expect(learner.getByTestId("quiz-unanswered")).toContainText("2 questions are unanswered. Submit anyway?");
  await learner.getByTestId("quiz-submit-anyway").click();
  await expect(learner.getByTestId("quiz-score")).toContainText("Not passed yet: 33%");
  await expect(learner.getByTestId("quiz-score")).toContainText("2 of 6 right");
  await expect(question(2).getByTestId("question-result")).toContainText("Wrong");
  await expect(question(1).getByTestId("question-result")).toContainText("Right");
  // Explanations after every try, right or wrong.
  await expect(question(2)).toContainText("WHERE and ORDER BY are clauses.");
  await expect(question(4)).toContainText("It is the primary key.");
  await expect((await openLessonList(learner)).getByTestId(`outline-lesson-${course.quizId}`)).toHaveAttribute("data-completed", "false");
  await closeLessonList(learner);

  // Try 2: a fresh read of the quiz, all six right.
  await learner.getByTestId("quiz-retry").click();
  await expect(learner.getByTestId("quiz-submit")).toBeVisible();
  await expect.poll(() => quizPayloads.length).toBe(2);
  await question(1).getByRole("radio", { name: "SELECT" }).click();
  await question(2).getByRole("checkbox", { name: "WHERE" }).click();
  await question(2).getByRole("checkbox", { name: "ORDER BY" }).click();
  await question(3).getByRole("radio", { name: "False" }).click();
  await question(4).getByRole("textbox", { name: "Your answer" }).fill("  Primary ");
  await chooseMatch({ page: learner, question: question(5), left: "INSERT", right: "adds rows" });
  await chooseMatch({ page: learner, question: question(5), left: "DELETE", right: "removes rows" });
  await chooseMatch({ page: learner, question: question(5), left: "UPDATE", right: "changes rows" });
  await putInOrder({ question: question(6), target: ["SELECT", "FROM", "WHERE"] });
  await learner.getByTestId("quiz-submit").click();
  await expect(learner.getByTestId("quiz-score")).toContainText("Passed: 100%");

  // The lesson ticks, and stays passed after a reload.
  await expect((await openLessonList(learner)).getByTestId(`outline-lesson-${course.quizId}`)).toHaveAttribute("data-completed", "true");
  await expect(learner.getByTestId("course-percent")).toContainText("1 of 1 done · 100%");
  await learner.reload();
  await expect(learner.getByTestId("quiz-already-passed")).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});

test("a visitor sees the quiz locked, with no questions sent", async ({ page, goto, browser }) => {
  test.setTimeout(90_000);
  const suffix = `qv${Date.now().toString(36)}`;
  const course = await publishQuizCourse({ page, goto, suffix });
  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`${HOST}${publicLessonPath({ courseId: course.courseId, lessonId: course.quizId })}`);
  await expect(visitor.getByText("Sign up free to take this quiz.")).toBeVisible();
  await expect(visitor.getByTestId("quiz-lesson")).toHaveCount(0);
  await expect(visitor.getByText("Which keyword reads rows?")).toHaveCount(0);
  await context.close();
});

test("quiz submits are limited per user: after 10 tries in a minute, 429 RATE_LIMITED", async ({ page, goto }) => {
  test.setTimeout(90_000);
  const suffix = `qr${Date.now().toString(36)}`;
  const course = await publishQuizCourse({ page, goto, suffix });
  // The author's preview: graded and never saved, but counted like any signed-in user's tries.
  const rpc = rpcAs({ page, origin: HOST });
  const quiz = await rpc.quiz.get({ lessonId: course.quizId });
  const answers = quiz.questions.map((question) => ({ questionId: question.id, version: question.version, answer: null }));
  let limitedAt = 0;
  for (let attempt = 1; attempt <= 20 && limitedAt === 0; attempt += 1) {
    try {
      await rpc.quiz.submit({ lessonId: course.quizId, answers });
    } catch (error) {
      expect(error).toMatchObject({ code: "RATE_LIMITED", status: 429 });
      limitedAt = attempt;
    }
  }
  // RATE_LIMIT_QUIZ allows 10 a minute; the general API limit (300) is far away.
  expect(limitedAt, "no 429 within 20 tries (limit is 10 per minute)").toBeGreaterThan(10);
  // Reading the quiz is not counted by the quiz limit.
  await expect(rpc.quiz.get({ lessonId: course.quizId })).resolves.toMatchObject({ lessonId: course.quizId });
});

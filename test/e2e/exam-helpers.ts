import type { ConsoleMessage, Page } from "@playwright/test";
import { expect, HOST } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor } from "./author-helpers";

// Shared by the exam and certificate e2e specs: a published course with a final exam, and answering a try.

export { HOST };

const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/** True for what Turnstile's own script and frame log on the sign-in page: Cloudflare's messages, not the app's. */
export function isFromTurnstile(message: ConsoleMessage) {
  return message.location().url.startsWith(TURNSTILE_ORIGIN);
}

/** Errors the page logs, without Turnstile's own. */
export function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !isFromTurnstile(message)) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

/**
 * Problems without the line the browser logs for a 409 answer the page handled itself (a stale version or a step that
 * isn't allowed yet, each shown as a message): "Failed to load resource: the server responded with a status of 409".
 * Any other problem stays, a page error that mentions 409 included.
 */
export function withoutHandledConflicts(problems: string[]) {
  return problems.filter((problem) => !/^Failed to load resource: the server responded with a status of 409\b/.test(problem));
}

interface SignInOptions {
  page: Page;
  email: string;
  password: string;
}

/**
 * Fills in the open sign-in page and submits it. Cloudflare's test widget passes on its own after a moment, and the server
 * checks its token with Cloudflare, so this needs internet (CI has it).
 */
export async function signIn(options: SignInOptions) {
  const { page, email, password } = options;
  await expect(page.locator("input[name='cf-turnstile-response']")).toHaveValue(/.+/, { timeout: 20_000 });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Fills in the open sign-up page and submits it, up to "Check your email". Needs internet, as signIn does. */
export async function signUpOnPage(options: Pick<SignInOptions, "page" | "email">) {
  const { page, email } = options;
  await expect(page.locator("input[name='cf-turnstile-response']")).toHaveValue(/.+/, { timeout: 20_000 });
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
}

/** Opens the emailed link and saves the account's first password, which signs in and goes back to where the sign-up began. */
export async function choosePasswordOnPage(options: { page: Page; link: string; password: string }) {
  const { page, link, password } = options;
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Choose your password" })).toBeVisible();
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Save password", exact: true }).click();
}

interface PublishExamCourseOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
  suffix: string;
}

/**
 * A published course with two sections, one reading each, and 10 true/false exam questions per section at 10 per try:
 * "Claim n" is true when n is even, so the test can answer right or wrong on purpose.
 */
export async function publishExamCourse(options: PublishExamCourseOptions) {
  const { page, goto, suffix } = options;
  const email = `exam-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs({ page, origin: HOST });

  grantAdmin({ email });
  const category = await rpc.category.create({ name: `Exams ${suffix}`, slug: `exams-${suffix}` });
  const title = `Exam course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Basics" });
  course = await rpc.section.create({ courseId: course.id, title: "Joins" });
  const lessonIds: string[] = [];
  for (const [index, section] of course.sections.entries()) {
    const lesson = await rpc.lesson.create({ type: "document", sectionId: section.id, title: `Read ${index + 1}`, durationSeconds: 60 });
    await rpc.lesson.update({
      id: lesson.id,
      expectedVersion: lesson.version,
      title: `Read ${index + 1}`,
      durationSeconds: 60,
      documentBody: "Reading.\n",
    });
    lessonIds.push(lesson.id);
    for (let n = index * 10 + 1; n <= index * 10 + 10; n += 1) {
      await rpc.question.create({ pool: "exam", sectionId: section.id, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
    }
  }
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { courseId: course.id, lessonIds };
}

interface PublishLessonsOnlyCourseOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
  suffix: string;
  poolQuestions?: number;
}

/**
 * A published course with the exam off (the default for a new course): two sections with one reading each and, when
 * `poolQuestions` is more than 0, that many exam questions kept in the pool (too few to turn the exam on at 20 per try).
 */
export async function publishLessonsOnlyCourse(options: PublishLessonsOnlyCourseOptions) {
  const { page, goto, suffix, poolQuestions = 0 } = options;
  const email = `lessons-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs({ page, origin: HOST });

  grantAdmin({ email });
  const category = await rpc.category.create({ name: `Lessons ${suffix}`, slug: `lessons-${suffix}` });
  const title = `Lessons course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Basics" });
  course = await rpc.section.create({ courseId: course.id, title: "Joins" });
  const lessonIds: string[] = [];
  for (const [index, section] of course.sections.entries()) {
    const lesson = await rpc.lesson.create({ type: "document", sectionId: section.id, title: `Read ${index + 1}`, durationSeconds: 60 });
    await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: `Read ${index + 1}`, durationSeconds: 60, documentBody: "Reading.\n" });
    lessonIds.push(lesson.id);
  }
  const firstSection = course.sections[0];
  if (!firstSection) throw new Error("The course has no section");
  for (let n = 1; n <= poolQuestions; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId: firstSection.id, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { courseId: course.id, lessonIds, title };
}

interface AnswerAllOptions {
  page: Page;
  right: (position: number) => boolean;
}

/** Answers every question of the open try: right when `right` says so for that question, else wrong. */
export async function answerAll(options: AnswerAllOptions) {
  const { page, right } = options;
  for (let position = 1; position <= 10; position += 1) {
    const question = page.getByTestId(`exam-question-${position}`);
    const prompt = await question.locator("p").first().innerText();
    const claim = Number(/Claim (\d+)/.exec(prompt)?.[1]);
    const isTrue = claim % 2 === 0;
    const pick = right(position) === isTrue ? "True" : "False";
    await question.getByRole("radio", { name: pick }).click();
  }
  await expect(page.getByTestId("exam-save-state")).toHaveText("All answers saved");
}

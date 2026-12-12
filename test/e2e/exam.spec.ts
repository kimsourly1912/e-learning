import type { Page } from "@playwright/test";
import { expect, test } from "@nuxt/test-utils/playwright";
import { queryLocalDb, rpcAs, seedAuthor, seedLearner } from "./author-helpers";

// M10's "done when" on the built Worker: a learner fails a try and sees section scores, then passes and sees the
// certificate, and the database holds exactly one certificate row. The exam payload holds no answers.

const HOST = "http://127.0.0.1:8787";

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/**
 * A published course with two sections, one reading each, and 10 true/false exam questions per section at 10 per try:
 * "Claim n" is true when n is even, so the test can answer right or wrong on purpose.
 */
async function publishExamCourse(page: Page, goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>, suffix: string) {
  const email = `exam-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor(email, password);
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn(page, email, password);
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs(page, HOST);

  const category = await rpc.category.create({ name: `Exams ${suffix}`, slug: `exams-${suffix}` });
  const title = `Exam course ${suffix}`;
  const slug = `exam-course-${suffix}`;
  let course = await rpc.course.create({ title, slug });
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
      documentBody: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Reading." }] }] },
    });
    lessonIds.push(lesson.id);
    for (let n = index * 10 + 1; n <= index * 10 + 10; n += 1) {
      await rpc.question.create({ pool: "exam", sectionId: section.id, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
    }
  }
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, slug, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10 });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { slug, lessonIds };
}

/** Answers every question of the open try: right when `right` says so for that question, else wrong. */
async function answerAll(page: Page, right: (position: number) => boolean) {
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

test("done when: a learner fails a try and sees section scores, then passes and gets exactly one certificate", async ({ page, goto, browser }) => {
  test.setTimeout(150_000);
  const suffix = `e${Date.now().toString(36)}`;
  const course = await publishExamCourse(page, goto, suffix);
  const email = `exam-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner(email, password);

  const context = await browser.newContext();
  const learner = await context.newPage();
  const problems = collectProblems(learner);
  const examPayloads: string[] = [];
  learner.on("response", async (response) => {
    if (/\/rpc\/exam\/(get|start)$/.test(response.url())) examPayloads.push(await response.text());
  });

  const examPath = `/learn/${course.slug}/exam`;
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(examPath)}`);
  await signIn(learner, email, password);
  await learner.waitForURL((url) => url.pathname === examPath);
  await expect(learner.getByTestId("exam-locked")).toContainText("Finish 2 more lessons");

  // Finish both readings, then the page asks for the certificate name before the first try.
  const rpc = rpcAs(learner, HOST);
  for (const lessonId of course.lessonIds) await rpc.progress.completeDocument({ lessonId });
  await learner.reload();
  await learner.getByTestId("certificate-name").fill("Sok Dara");
  await learner.getByTestId("certificate-name-save").click();
  await expect(learner.getByTestId("exam-certificate-name")).toContainText("Sok Dara");

  // Try 1: 2 of 10 right. Section scores, no answers.
  await learner.getByTestId("exam-start").click();
  await expect(learner.getByTestId("exam-timer")).toHaveText(/^\s*\d+:\d\d\s*$/);
  await answerAll(learner, (position) => position <= 2);
  await learner.getByTestId("exam-submit").click();
  await expect(learner.getByTestId("exam-score")).toContainText("Try 1 not passed: 20%");
  await expect(learner.getByTestId("exam-sections")).toContainText("Basics");
  await expect(learner.getByTestId("exam-sections")).toContainText("Joins");
  for (const payload of examPayloads) {
    for (const leak of ["\"correct\"", "answerKey", "answer_key", "questionId"]) expect(payload).not.toContain(leak);
  }

  // Try 2: all right. The certificate, and one row in the database.
  await learner.getByTestId("exam-start").click();
  await answerAll(learner, () => true);
  await learner.getByTestId("exam-submit").click();
  await expect(learner.getByTestId("exam-certificate")).toContainText("Sok Dara");
  await expect(learner.getByTestId("exam-score")).toContainText("Passed: 100%");
  await learner.reload();
  await expect(learner.getByTestId("exam-certificate")).toBeVisible();
  await expect(learner.getByTestId("exam-start")).toHaveCount(0);

  const rows = queryLocalDb<{ full_name: string; course_title: string }>(
    `select c.full_name, c.course_title from certificates c join user u on u.id = c.user_id where u.email = '${email}'`,
  );
  expect(rows).toEqual([{ full_name: "Sok Dara", course_title: `Exam course ${suffix}` }]);
  expect(problems).toEqual([]);
  await context.close();
});

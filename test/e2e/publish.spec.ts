import { expect, test } from "./fixtures";
import { rpcAs, seedAuthor } from "./author-helpers";

// M5's "done when" on the built Worker: write a quiz question in the question editor, fill the exam pool, publish
// the course, see the slug lock, and unpublish it again. The 20 exam pool questions are added through the API
// (the same procedures the exam page calls); the rest goes through the pages.

const HOST = "http://127.0.0.1:8787";

test("an author writes questions, publishes a course and unpublishes it", async ({ page, goto }) => {
  test.setTimeout(120_000);
  const suffix = Date.now().toString(36);
  const email = `publisher-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor(email, password);

  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/author");

  await page.getByLabel("New course title").fill(`Published ${suffix}`);
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/\/author\/courses\/[^/]+$/);
  const courseUrl = page.url();
  const courseId = courseUrl.split("/").at(-1) ?? "";

  await page.getByLabel("New section").fill("Basics");
  await page.getByRole("button", { name: "Add section" }).click();
  const section = page.getByTestId("section-0");
  await section.getByRole("button", { name: "Add lesson" }).click();
  await section.getByText("Quiz", { exact: true }).click();
  await expect(section.getByRole("radio", { name: "Quiz" })).toBeChecked();
  await section.getByLabel("Title").fill("Check yourself");
  await section.getByRole("button", { name: "Add lesson" }).click();
  await expect(section.getByText("No questions yet")).toBeVisible();

  // Nothing is ready yet: the publish button explains why.
  const publishing = page.getByTestId("publishing");
  await expect(publishing.getByText("Choose a category.")).toBeVisible();
  await expect(publishing.getByText("Every quiz lesson needs at least one question.")).toBeVisible();
  await expect(publishing.getByRole("button", { name: "Publish" })).toBeDisabled();

  // A quiz question through the question editor: true or false, with an explanation.
  await section.getByRole("link", { name: "Check yourself" }).click();
  await page.waitForURL(/\/lessons\//);
  const quiz = page.getByTestId("quiz-questions");
  await quiz.getByRole("button", { name: "Add a question" }).click();
  await quiz.getByLabel("Question type").click();
  await page.getByRole("option", { name: "True or false" }).click();
  await quiz.getByRole("textbox", { name: "Question" }).fill("SELECT reads rows from a table.");
  await quiz.getByRole("textbox", { name: "Explanation" }).fill("SELECT is the read statement.");
  await quiz.getByRole("button", { name: "Add question" }).click();
  await expect(quiz.getByTestId("question-0")).toContainText("SELECT reads rows from a table.");

  // A category, 10 questions per try and a pool of 20, through the API the pages use.
  const rpc = rpcAs(page, HOST);
  const category = await rpc.category.create({ name: `Data ${suffix}`, slug: `data-${suffix}` });
  const course = await rpc.course.get({ id: courseId });
  await rpc.course.update({
    id: courseId, expectedVersion: course.version, title: course.title, slug: course.slug, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10,
  });
  const sectionId = course.sections[0]?.id ?? "";
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }

  await goto(`${courseUrl}/exam`, { waitUntil: "hydration" });
  await expect(page.getByTestId("pool-status")).toContainText("20 of at least 20 questions");

  await goto(courseUrl, { waitUntil: "hydration" });
  await expect(page.getByTestId("section-0").getByText("1 question")).toBeVisible();
  await expect(publishing.getByText("Ready to publish.")).toBeVisible();
  await publishing.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("published", { exact: true })).toBeVisible();
  await expect(page.getByTestId("course-slug")).toBeDisabled();

  await publishing.getByRole("button", { name: "Unpublish" }).click();
  // Unpublish asks first, in a modal (not the browser's confirm box).
  await page.getByRole("dialog", { name: "Unpublish this course?" }).getByRole("button", { name: "Unpublish" }).click();
  await expect(page.getByText("unpublished", { exact: true })).toBeVisible();
  await expect(publishing.getByRole("button", { name: "Publish again" })).toBeEnabled();
  // The slug stays locked after an unpublish (decision 0020).
  await expect(page.getByTestId("course-slug")).toBeDisabled();
});

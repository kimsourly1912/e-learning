import { expect, test } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor } from "./author-helpers";

// M5's "done when" on the built Worker: write a quiz question in the question editor, fill the exam pool, publish
// the course, and unpublish it again. Seed the existing pool through the real API.

const HOST = "http://127.0.0.1:8787";

test("an author writes questions, publishes a course and unpublishes it", async ({ page, goto }) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const suffix = Date.now().toString(36);
  const email = `publisher-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });

  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/author");

  await page.getByRole("button", { name: "New course", exact: true }).click();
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
  await expect(publishing.getByRole("button", { name: "Review & publish" })).toBeDisabled();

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

  // A category, 10 questions per try and a pool of 19, through the API the pages use.
  const rpc = rpcAs({ page, origin: HOST });
  grantAdmin({ email });
  const category = await rpc.category.create({ name: `Data ${suffix}`, slug: `data-${suffix}` });
  const course = await rpc.course.get({ id: courseId });
  await rpc.course.update({
    id: courseId, expectedVersion: course.version, title: course.title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true,
  });
  const sectionId = course.sections[0]?.id ?? "";
  for (let n = 1; n <= 19; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }

  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.route("**/rpc/question/examPool", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await goto(`${courseUrl}/exam`, { waitUntil: "hydration" });
  await page.getByTestId("exam-pool-error").getByRole("button", { name: "Retry" }).click();
  const examSection = page.getByTestId(`exam-section-${sectionId}`);
  await expect(page.getByTestId("pool-status")).toContainText("Add 1 more question");
  await examSection.getByRole("button", { name: "Add question" }).click();
  const addDialog = page.getByRole("dialog", { name: "Add exam question" });
  await addDialog.getByRole("button", { name: "Add question" }).click();
  await expect(addDialog.getByRole("textbox", { name: "Question" })).toBeFocused();
  await expect(addDialog.getByText("Enter the question", { exact: true })).toBeVisible();
  const addPrompt = addDialog.getByRole("textbox", { name: "Question" });
  const oneLineHeight = await addPrompt.evaluate((el) => el.clientHeight);
  await addPrompt.fill("Line one\nLine two\nLine three");
  await expect.poll(() => addPrompt.evaluate((el) => el.clientHeight)).toBeGreaterThan(oneLineHeight);
  await addDialog.getByRole("button", { name: "Close", exact: true }).click();
  const discardDialog = page.getByRole("dialog", { name: "Discard changes to this question?" });
  await discardDialog.getByRole("button", { name: "Cancel" }).click();
  await expect(addPrompt).toHaveValue("Line one\nLine two\nLine three");
  await addDialog.getByLabel("Question type").click();
  await page.getByRole("option", { name: "Matching" }).click();
  await expect.poll(() => addDialog.evaluate((el) => ({
    width: el.clientWidth,
    overflows: el.scrollWidth > el.clientWidth || document.documentElement.scrollWidth > window.innerWidth,
  }))).toEqual({ width: 320, overflows: false });
  await addDialog.getByLabel("Question type").click();
  await page.getByRole("option", { name: "Ordering" }).click();
  await addPrompt.fill("Order the SQL steps.");
  await expect.poll(() => addPrompt.evaluate((el) => el.clientHeight)).toBe(oneLineHeight);
  await addDialog.getByRole("textbox", { name: "Step 1" }).fill("Insert rows");
  await addDialog.getByRole("textbox", { name: "Step 2" }).fill("Create a table");
  await addDialog.getByRole("button", { name: "Add a step" }).click();
  await addDialog.getByRole("textbox", { name: "Step 3" }).fill("Read rows");
  await expect.poll(() => addDialog.getByRole("textbox", { name: "Step 1" }).evaluate((el) => {
    const row = el.closest("li");
    return !!row && el.clientWidth > row.clientWidth / 2 && row.scrollWidth <= row.clientWidth;
  })).toBe(true);
  const steps = addDialog.getByRole("list");
  await steps.evaluate((el) => {
    el.addEventListener("transitionrun", (event) => {
      if ((event as TransitionEvent).propertyName === "transform") el.dataset.moved = "true";
    });
  });
  const firstHandle = addDialog.getByRole("button", { name: "Move step 1", exact: true });
  const secondHandle = addDialog.getByRole("button", { name: "Move step 2", exact: true });
  await firstHandle.press("ArrowDown");
  await expect(steps).toHaveAttribute("data-moved", "true");
  await expect(addDialog.getByRole("textbox", { name: "Step 1" })).toHaveValue("Create a table");
  await expect(secondHandle).toBeFocused();
  await secondHandle.press("ArrowUp");
  await expect(addDialog.getByRole("textbox", { name: "Step 1" })).toHaveValue("Insert rows");

  await firstHandle.dragTo(steps.getByRole("listitem").nth(1), { targetPosition: { x: 20, y: 31 } });
  await expect(addDialog.getByRole("textbox", { name: "Step 1" })).toHaveValue("Create a table");
  await expect(addDialog.getByRole("textbox", { name: "Step 2" })).toHaveValue("Insert rows");
  const create = Promise.withResolvers<undefined>();
  // The write succeeds, then fetching the whole pool fails. The saved row should already be visible.
  await page.route("**/rpc/question/examPool", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.route("**/rpc/question/create", async (route) => {
    await create.promise;
    await route.continue();
  }, { times: 1 });
  try {
    await addDialog.getByRole("button", { name: "Add question" }).click();
    await expect(addDialog.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await expect(addDialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await expect(addDialog.getByRole("button", { name: "Close", exact: true })).toBeDisabled();
    await expect(firstHandle).toBeDisabled();
    await expect(addDialog.getByRole("textbox", { name: "Question" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(addDialog).toBeVisible();
  } finally {
    create.resolve(undefined);
  }
  await expect(addDialog).toBeHidden();
  await expect(page.getByTestId("pool-status")).toContainText("20 questions");
  const added = examSection.getByRole("listitem").filter({ hasText: "Order the SQL steps." });
  await expect(added.getByRole("button", { name: "Edit question" })).toBeFocused();
  await expect(added.getByRole("button", { name: "Edit question" })).toHaveText("");
  await expect(added.getByRole("button", { name: "Remove question" })).toHaveText("");
  await page.getByRole("button", { name: "Retry refresh" }).click();
  await expect(page.getByTestId("exam-pool-error")).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 800 });
  await added.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit exam question" });
  const prompt = editDialog.getByRole("textbox", { name: "Question" });
  await prompt.fill("My unsaved draft");
  const examPool = await rpc.question.examPool({ courseId });
  const original = examPool.sections.flatMap(({ questions }) => questions).find(({ question }) => question.prompt === "Order the SQL steps.");
  if (!original) throw new Error("Expected the question added in the editor");
  expect(original.question).toMatchObject({ type: "ordering", items: ["Create a table", "Insert rows", "Read rows"] });
  const latestPrompt = `Updated in another tab ${"x".repeat(240)}`;
  await rpc.question.update({ id: original.id, expectedVersion: original.version, question: { ...original.question, prompt: latestPrompt } });
  await editDialog.getByRole("button", { name: "Save question" }).click();
  await expect(editDialog.getByText("This question changed in another tab")).toBeVisible();
  await expect(prompt).toHaveValue("My unsaved draft");
  await expect(editDialog.getByRole("button", { name: "Save question" })).toBeDisabled();
  await editDialog.getByRole("button", { name: "Load latest version" }).click();
  await page.getByRole("dialog", { name: "Discard changes to this question?" }).getByRole("button", { name: "Load latest version" }).click();
  await expect(prompt).toHaveValue(latestPrompt);
  await editDialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(editDialog).toBeHidden();

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => examSection.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  const removable = examSection.getByRole("listitem").filter({ has: page.getByText("Claim 1", { exact: true }) });
  await page.route("**/rpc/question/remove", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await removable.getByRole("button", { name: "Remove" }).click();
  const confirmRemove = page.getByRole("dialog", { name: "Remove this exam question?" });
  await confirmRemove.getByRole("button", { name: "Remove question" }).click();
  await expect(removable.getByRole("alert")).toBeVisible();
  const remove = Promise.withResolvers<undefined>();
  await page.route("**/rpc/question/remove", async (route) => {
    await remove.promise;
    await route.continue();
  }, { times: 1 });
  try {
    await removable.getByRole("button", { name: "Remove" }).click();
    await confirmRemove.getByRole("button", { name: "Remove question" }).click();
    await expect(removable.getByRole("button", { name: "Removing…" })).toBeDisabled();
  } finally {
    remove.resolve(undefined);
  }
  await expect(removable).toBeHidden();
  await expect(page.getByTestId("pool-status")).toContainText("19 questions");
  await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: "Replacement question", explanation: null, correct: true } });

  await goto(courseUrl, { waitUntil: "hydration" });
  await expect(page.getByTestId("section-0").getByText("1 question")).toBeVisible();
  await expect(publishing.getByText("Ready for review.")).toBeVisible();
  const reviewButton = publishing.getByRole("button", { name: "Review & publish" });
  const review = page.getByRole("dialog", { name: "Review course before publishing" });
  await reviewButton.click();
  await review.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByText("draft", { exact: true })).toBeVisible();
  await reviewButton.click();
  await review.getByRole("button", { name: "Publish course" }).click();
  await expect(page.getByText("published", { exact: true })).toBeVisible();

  await page.getByTestId("course-more-actions").click();
  await page.getByTestId("unpublish").click();
  // Unpublish asks first, in a modal (not the browser's confirm box).
  await page.getByRole("dialog", { name: "Unpublish this course?" }).getByRole("button", { name: "Unpublish" }).click();
  await expect(page.getByText("unpublished", { exact: true })).toBeVisible();
  await expect(reviewButton).toBeEnabled();
  // M23: a course that has left draft is edited through an update, so its exam page says so until one is started.
  await goto(`${courseUrl}/exam`, { waitUntil: "hydration" });
  await expect(page.getByTestId("exam-needs-update")).toBeVisible();
  await goto(courseUrl, { waitUntil: "hydration" });
  await page.getByTestId("start-update").click();
  await expect(page.getByTestId("update-banner")).toBeVisible();
  // Inside an update the pool is free, as in a draft: no minimum is enforced on removes (publish checks it).
  await goto(`${courseUrl}/exam`, { waitUntil: "hydration" });
  await expect(page.getByTestId("exam-needs-update")).toHaveCount(0);
  await expect(page.getByTestId("pool-status")).not.toContainText("Add a question before removing one.");
  await expect(examSection.getByRole("listitem").filter({ hasText: "Updated in another tab" }).getByRole("button", { name: "Remove" })).toBeEnabled();
  expect(pageErrors).toEqual([]);
});

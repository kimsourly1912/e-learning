import type { Browser, Page } from "@playwright/test";
import { courseHref, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, HOST, test } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { signIn } from "./exam-helpers";

// M28 on the built Worker (decision 0068): the admin suspends an account and lifts it, and takes a course down and
// restores it. The e2e database is shared by every spec, so each name carries a suffix.

const PASSWORD = "admin actions password";

interface SessionForOptions {
  browser: Browser;
  email: string;
}

async function sessionFor(options: SessionForOptions) {
  const { browser, email } = options;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${HOST}/sign-in`);
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname !== "/sign-in");
  return page;
}

/** An admin, signed in first: an admin can't sign in with a password, and the actions want a sign-in from today. */
async function adminSession(options: SessionForOptions) {
  const { browser, email } = options;
  await seedLearner({ email, password: PASSWORD });
  const page = await sessionFor({ browser, email });
  grantAdmin({ email });
  return page;
}

interface ActOptions {
  admin: Page;
  reason: string;
}

async function confirmWithReason(options: ActOptions) {
  const { admin, reason } = options;
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Reason").fill(reason);
  await dialog.getByTestId("action-confirm").click();
  await expect(dialog).toBeHidden();
}

test("the admin suspends a signed-in learner, then lifts it", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = `s${Date.now().toString(36)}`;
  const admin = await adminSession({ browser, email: `actions-admin-${suffix}@example.com` });
  const email = `actions-learner-${suffix}@example.com`;
  await seedLearner({ email, password: PASSWORD });
  const learner = await sessionFor({ browser, email });

  await admin.goto(`${HOST}/admin/users?q=${encodeURIComponent(email)}`);
  await admin.getByTestId("user-table").getByRole("link", { name: email }).click();
  await admin.getByTestId("action-suspend").click();
  await confirmWithReason({ admin, reason: "Testing a suspension." });
  await expect(admin.getByTestId("suspended-reason")).toContainText("Testing a suspension.");

  await test.step("the learner's next page is signed out, and sign-in says why", async () => {
    await learner.goto(`${HOST}/my-learning`);
    await learner.waitForURL((url) => url.pathname === "/sign-in");
    await signIn({ page: learner, email, password: PASSWORD });
    await expect(learner.getByText("This account is suspended.")).toBeVisible();
  });

  await test.step("after the lift the learner signs in again", async () => {
    await admin.getByTestId("action-unsuspend").click();
    await confirmWithReason({ admin, reason: "Sorted out." });
    await expect(admin.getByTestId("action-suspend")).toBeVisible();

    await learner.goto(`${HOST}/sign-in?returnTo=/my-learning`);
    await signIn({ page: learner, email, password: PASSWORD });
    await learner.waitForURL((url) => url.pathname === "/my-learning");
  });
});

test("the admin takes a course down for an enrolled learner, then restores it", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = `t${Date.now().toString(36)}`;
  const admin = await adminSession({ browser, email: `takedown-admin-${suffix}@example.com` });
  const category = await rpcAs({ page: admin, origin: HOST }).category.create({ name: `Actions ${suffix}`, slug: `actions-${suffix}` });

  const authorEmail = `takedown-author-${suffix}@example.com`;
  await seedAuthor({ email: authorEmail, password: PASSWORD });
  const author = await sessionFor({ browser, email: authorEmail });
  const rpc = rpcAs({ page: author, origin: HOST });
  const title = `Takedown course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const sectionId = course.sections[0]?.id ?? "";
  const lesson = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 120 });
  await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: "Read this", durationSeconds: 120, documentBody: "The reading text.\n" });
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 20, examEnabled: false });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  const ids = { courseId: course.id, lessonId: lesson.id };

  const learnerEmail = `takedown-learner-${suffix}@example.com`;
  await seedLearner({ email: learnerEmail, password: PASSWORD });
  const learner = await sessionFor({ browser, email: learnerEmail });
  await learner.goto(`${HOST}${publicLessonPath(ids)}`);
  await learner.getByTestId("mark-complete").click();
  await expect(learner.getByTestId("document-done")).toBeVisible();

  /** A new visitor each time: public pages may sit in a browser's cache for a minute. */
  async function catalogCards() {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${HOST}/courses?q=${encodeURIComponent(title)}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    return page.getByTestId("course-card");
  }
  await expect(await catalogCards()).toHaveCount(1);

  await admin.goto(`${HOST}/admin/courses?q=${encodeURIComponent(title)}`);
  await admin.getByTestId("course-takedown").click();
  await confirmWithReason({ admin, reason: "Testing a takedown." });
  await expect(admin.getByTestId("taken-down")).toBeVisible();

  await test.step("the learner gets not found, and the catalog no longer lists it", async () => {
    // Addresses this browser hasn't opened yet, so nothing comes from its cache.
    await learner.goto(`${HOST}${courseHref(ids.courseId)}`);
    await expect(learner.getByRole("heading", { name: "Course not found" })).toBeVisible();
    await learner.goto(`${HOST}${playerLessonPath(ids)}`);
    await expect(learner.getByRole("heading", { name: "Lesson not found" })).toBeVisible();
    await expect(await catalogCards()).toHaveCount(0);
  });

  await test.step("the author sees why, and can't publish", async () => {
    await author.goto(`${HOST}/author/courses/${ids.courseId}`);
    await expect(author.getByTestId("taken-down-notice")).toContainText("Testing a takedown.");
    await author.getByTestId("start-update").click();
    await author.getByTestId("update-review-link").click();
    await expect(author.getByTestId("publish-update")).toBeDisabled();
    await expect(author.getByTestId("publish-update-taken-down")).toBeVisible();
  });

  await test.step("after the restore the learner continues", async () => {
    await admin.getByTestId("course-restore").click();
    await confirmWithReason({ admin, reason: "Fixed." });
    await expect(admin.getByTestId("taken-down")).toHaveCount(0);

    await learner.goto(`${HOST}${playerLessonPath(ids)}`);
    await expect(learner.getByText("The reading text.")).toBeVisible();
    await expect(learner.getByTestId("document-done")).toBeVisible();
  });
});

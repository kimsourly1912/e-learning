import type { Browser, Page } from "@playwright/test";
import { courseHref, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, HOST, test } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { signIn } from "./exam-helpers";

// M28 on the built Worker (decisions 0068 and 0078): the admin suspends an account and lifts it, takes a course down and
// restores it, acts on a course report and reads it in the audit log, and makes an author; a look-alike name is refused. The e2e database is shared by every spec, so each name carries a suffix.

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
  /** Left out for a lift or a restore: those dialogs ask for none. */
  reason?: string;
}

async function confirmAction(options: ActOptions) {
  const { admin, reason } = options;
  const dialog = admin.getByRole("dialog");
  if (reason) await dialog.getByLabel("Reason").fill(reason);
  else await expect(dialog.getByLabel("Reason")).toHaveCount(0);
  await dialog.getByTestId("action-confirm").click();
  await expect(dialog).toBeHidden();
}

interface PublishSmallCourseOptions {
  browser: Browser;
  suffix: string;
  categoryId: string;
}

/** A published course with one reading, by an author of its own. */
async function publishSmallCourse(options: PublishSmallCourseOptions) {
  const { browser, suffix, categoryId } = options;
  const authorEmail = `small-author-${suffix}@example.com`;
  await seedAuthor({ email: authorEmail, password: PASSWORD });
  const author = await sessionFor({ browser, email: authorEmail });
  const rpc = rpcAs({ page: author, origin: HOST });
  const title = `Small course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const sectionId = course.sections[0]?.id ?? "";
  const lesson = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 120 });
  await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: "Read this", durationSeconds: 120, documentBody: "The reading text.\n" });
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId, examQuestionsPerTry: 20, examEnabled: false });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { author, title, courseId: course.id, lessonId: lesson.id };
}

test("the admin suspends a signed-in learner, then lifts it", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = `s${Date.now().toString(36)}`;
  const admin = await adminSession({ browser, email: `actions-admin-${suffix}@example.com` });
  const email = `actions-learner-${suffix}@example.com`;
  await seedLearner({ email, password: PASSWORD });
  const learner = await sessionFor({ browser, email });

  await admin.goto(`${HOST}/admin/users?q=${encodeURIComponent(email)}`);
  await admin.getByTestId("user-directory").getByRole("link", { name: email }).click();
  await admin.getByTestId("action-suspend").click();
  await confirmAction({ admin, reason: "Testing a suspension." });
  await expect(admin.getByTestId("suspended-reason")).toContainText("Testing a suspension.");

  await test.step("the learner's next page is signed out, and sign-in says why", async () => {
    await learner.goto(`${HOST}/my-learning`);
    await learner.waitForURL((url) => url.pathname === "/sign-in");
    await signIn({ page: learner, email, password: PASSWORD });
    await expect(learner.getByText("This account is suspended.")).toBeVisible();
  });

  await test.step("after the lift the learner signs in again", async () => {
    await admin.getByTestId("action-unsuspend").click();
    await confirmAction({ admin });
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

  const { author, title, ...ids } = await publishSmallCourse({ browser, suffix, categoryId: category.id });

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
  await admin.getByTestId("course-menu").click();
  await admin.getByRole("menuitem", { name: "Take down" }).click();
  await confirmAction({ admin, reason: "Testing a takedown." });
  const row = admin.getByTestId("course-row");
  await expect(row.getByTestId("taken-down")).toHaveText("taken down");
  await expect(row.getByTestId("takedown-reason")).toHaveText("Testing a takedown.");
  await expect(row.getByText("published", { exact: true })).toHaveCount(0);
  await expect(row.getByTestId("open-course")).toHaveCount(0);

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
    await confirmAction({ admin });
    await expect(admin.getByTestId("taken-down")).toHaveCount(0);

    await learner.goto(`${HOST}${playerLessonPath(ids)}`);
    await expect(learner.getByText("The reading text.")).toBeVisible();
    await expect(learner.getByTestId("document-done")).toBeVisible();
  });
});

test("a learner reports a course, the admin takes it down from the report, and the audit log shows it", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = `r${Date.now().toString(36)}`;
  const admin = await adminSession({ browser, email: `report-admin-${suffix}@example.com` });
  const category = await rpcAs({ page: admin, origin: HOST }).category.create({ name: `Reports ${suffix}`, slug: `reports-${suffix}` });
  const { title, courseId } = await publishSmallCourse({ browser, suffix, categoryId: category.id });
  const learnerEmail = `report-learner-${suffix}@example.com`;
  await seedLearner({ email: learnerEmail, password: PASSWORD });
  const learner = await sessionFor({ browser, email: learnerEmail });
  await learner.goto(`${HOST}${courseHref(courseId)}`);

  async function report() {
    await learner.getByTestId("report-course-open").click();
    const dialog = learner.getByRole("dialog", { name: "Report this course?" });
    await dialog.getByLabel("It is copied from someone else").click();
    await dialog.getByLabel("Note (optional)").fill("It copies my notes.");
    await dialog.getByTestId("course-report-send").click();
    return dialog;
  }
  await expect(await report()).toBeHidden();
  const second = await report();
  await expect(second.getByTestId("course-report-problem")).toContainText("You already reported this course.");

  await admin.goto(`${HOST}/admin/reports`);
  const card = admin.getByTestId("course-report").filter({ hasText: title });
  await expect(card).toContainText("1 report");
  await expect(card.getByTestId("course-report-note")).toHaveText("It copies my notes.");
  await expect(card.getByTestId("open-course")).toHaveAttribute("href", courseHref(courseId));
  await card.getByTestId("course-report-takedown").click();
  await confirmAction({ admin, reason: "Copied from another teacher." });
  await expect(card).toHaveCount(0);

  await admin.goto(`${HOST}/admin/audit?targetId=${courseId}`);
  await expect(admin.getByTestId("audit-feed")).toContainText("Took a course down");
});

test("a second author can't take a look-alike of the first author's name", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = `n${Date.now().toString(36)}`;
  async function authorProfilePage(email: string) {
    await seedAuthor({ email, password: PASSWORD });
    const page = await sessionFor({ browser, email });
    await page.goto(`${HOST}/author/profile`);
    return page;
  }
  async function saveName(options: { page: Page; name: string }) {
    const { page, name } = options;
    await page.getByLabel("Public name").fill(name);
    await page.getByRole("button", { name: "Save" }).click();
  }

  const first = await authorProfilePage(`name-first-${suffix}@example.com`);
  await saveName({ page: first, name: `Sokha ${suffix}` });
  await expect(first.getByTestId("profile-public-name")).toBeDisabled();

  const second = await authorProfilePage(`name-second-${suffix}@example.com`);
  await saveName({ page: second, name: `S.O.K.H.A-${suffix.toUpperCase()}` });
  await expect(second.getByTestId("profile-notice")).toContainText("Another author already uses this name");
});

test("the grant dialog shows the person before the admin makes them an author", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = `g${Date.now().toString(36)}`;
  const admin = await adminSession({ browser, email: `grant-admin-${suffix}@example.com` });
  const email = `grant-person-${suffix}@example.com`;
  await seedLearner({ email, password: PASSWORD });

  await admin.goto(`${HOST}/admin/authors`);
  await admin.getByRole("button", { name: "Make an author" }).click();
  await admin.getByLabel("Email").fill(email);
  await admin.getByLabel("Public name").fill(`Granted ${suffix}`);
  await admin.getByRole("button", { name: "Make author" }).click();
  const dialog = admin.getByRole("dialog", { name: "Make this person an author?" });
  await expect(dialog.getByTestId("grant-person")).toContainText("Not an author");
  await dialog.getByTestId("grant-confirm").click();
  await expect(dialog).toBeHidden();
  await admin.goto(`${HOST}/admin/users?q=${encodeURIComponent(email)}`);
  await expect(admin.getByTestId("user-directory")).toContainText(`Granted ${suffix}`);
});

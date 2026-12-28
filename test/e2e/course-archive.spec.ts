import type { Browser } from "@playwright/test";
import { publicLessonPath } from "#shared/utils/lesson-pages";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { signIn } from "./exam-helpers";
import { expect, HOST, test } from "./fixtures";

// Archive, restore and permanent delete on the built Worker (decision 0086). A delete can't be undone, so the whole way
// there is walked once by hand: the title to type, the button that stays off, and the refusal once a learner started.

const PASSWORD = "archive course password";

interface SessionForOptions {
  browser: Browser;
  email: string;
}

async function sessionFor(options: SessionForOptions) {
  const { browser, email } = options;
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${HOST}/sign-in`);
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname !== "/sign-in");
  return page;
}

interface PublishCourseOptions {
  browser: Browser;
  suffix: string;
}

/** A published course with one reading, and its author's page. */
async function publishCourse(options: PublishCourseOptions) {
  const { browser, suffix } = options;
  const adminEmail = `archive-admin-${suffix}@example.com`;
  await seedLearner({ email: adminEmail, password: PASSWORD });
  const admin = await sessionFor({ browser, email: adminEmail });
  grantAdmin({ email: adminEmail });
  const category = await rpcAs({ page: admin, origin: HOST }).category.create({ name: `Archive ${suffix}`, slug: `archive-${suffix}` });

  const email = `archive-author-${suffix}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  const author = await sessionFor({ browser, email });
  const rpc = rpcAs({ page: author, origin: HOST });
  const title = `Archive me ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const lesson = await rpc.lesson.create({ type: "document", sectionId: course.sections[0]?.id ?? "", title: "Read this", durationSeconds: 120 });
  await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: "Read this", durationSeconds: 120, documentBody: "The reading text.\n" });
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 20, examEnabled: false });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { author, rpc, title, courseId: course.id, lessonId: lesson.id };
}

test("the author archives a course, restores it, and deletes it for good", async ({ browser }) => {
  test.setTimeout(120_000);
  const { author, title, courseId } = await publishCourse({ browser, suffix: `a${Date.now().toString(36)}` });
  const courseUrl = `${HOST}/author/courses/${courseId}`;
  const listed = author.getByRole("listitem").filter({ hasText: title });

  async function archive() {
    await author.getByTestId("course-archive").click();
    await author.getByTestId("confirm-accept").click();
    await expect(author.getByTestId("archived-notice")).toBeVisible();
  }

  await author.goto(courseUrl);
  await expect(author.getByTestId("course-delete-info")).toContainText("Archive the course first");
  await expect(author.getByTestId("course-delete")).toHaveCount(0);
  await archive();

  await test.step("it is read-only, and only in the Archived view", async () => {
    await expect(author.getByTestId("start-update")).toHaveCount(0);
    await expect(author.getByTestId("course-more-actions")).toHaveCount(0);
    await author.goto(`${HOST}/author`);
    await expect(author.getByTestId("course-views")).toBeVisible();
    await expect(listed).toHaveCount(0);
    await author.getByRole("tab", { name: "Archived" }).click();
    await expect(listed).toHaveCount(1);
  });

  await test.step("a restore brings it back unpublished", async () => {
    await author.goto(courseUrl);
    await author.getByTestId("course-restore").click();
    await expect(author.getByTestId("archived-notice")).toHaveCount(0);
    await expect(author.getByTestId("start-update")).toBeVisible();
    await author.goto(`${HOST}/author`);
    await expect(listed).toContainText("unpublished", { ignoreCase: true });
  });

  await test.step("a delete needs the exact title", async () => {
    await author.goto(courseUrl);
    await archive();
    await author.getByTestId("course-delete").click();
    const dialog = author.getByRole("dialog", { name: "Delete this course permanently?" });
    await expect(dialog).toContainText("This can't be undone.");
    await expect(dialog.getByTestId("delete-course-confirm")).toBeDisabled();
    await dialog.getByTestId("delete-course-title").fill(`${title} no`);
    await expect(dialog.getByTestId("delete-course-confirm")).toBeDisabled();
    await dialog.getByTestId("delete-course-title").fill(title);
    await dialog.getByTestId("delete-course-confirm").click();
    await author.waitForURL((url) => url.pathname === "/author");
  });

  await author.goto(`${HOST}/author?view=archived`);
  await expect(author.getByText("No archived courses.")).toBeVisible();
  await author.goto(courseUrl);
  await expect(author.getByText("This course no longer exists.")).toBeVisible();
});

test("a course a learner started can be archived, never deleted", async ({ browser }) => {
  test.setTimeout(120_000);
  const suffix = `l${Date.now().toString(36)}`;
  const { author, rpc, courseId, lessonId } = await publishCourse({ browser, suffix });
  const email = `archive-learner-${suffix}@example.com`;
  await seedLearner({ email, password: PASSWORD });
  const learner = await sessionFor({ browser, email });
  await learner.goto(`${HOST}${publicLessonPath({ courseId, lessonId })}`);
  await learner.getByTestId("mark-complete").click();
  await expect(learner.getByTestId("document-done")).toBeVisible();

  await author.goto(`${HOST}/author/courses/${courseId}`);
  await expect(author.getByTestId("course-delete-info")).toContainText("You can archive it.");
  await author.getByTestId("course-archive").click();
  await author.getByTestId("confirm-accept").click();
  await expect(author.getByTestId("course-delete-info")).toHaveText("Learners have used this course. You can keep it archived.");
  await expect(author.getByTestId("course-delete")).toHaveCount(0);

  const { liveVersion } = await rpc.course.get({ id: courseId });
  await expect(rpc.course.delete({ id: courseId, expectedVersion: liveVersion })).rejects.toMatchObject({ code: "COURSE_HAS_LEARNERS" });
});

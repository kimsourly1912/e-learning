import { courseHref } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { queryLocalDb } from "./author-helpers";
import { collectProblems, HOST, publishLessonsOnlyCourse, withoutHandledConflicts } from "./exam-helpers";

// M23 part B on the built Worker: a published course is read-only until Start update; every edit then goes into a
// private update under a banner; Review lists what changes; Publish update makes it live in one step (learners see it
// after, not before); Discard asks first and throws it away; and a save made in a second tab makes Review reload.

const courseUrl = (courseId: string) => `/author/courses/${courseId}`;

test("a published course is read-only until Start update; the change reaches learners only after Publish update", async ({ page, goto, request }) => {
  test.setTimeout(150_000);
  const suffix = `u${Date.now().toString(36)}`;
  const course = await publishLessonsOnlyCourse({ page, goto, suffix });
  const problems = collectProblems(page);
  const renamed = `${course.title} v2`;
  const visitorSees = async () => (await request.get(`${HOST}${courseHref(course.courseId)}`)).text();

  // Read-only: a notice with Start update, no Save, no add buttons, the details form is off.
  await goto(`${courseUrl(course.courseId)}?tab=details`, { waitUntil: "hydration" });
  await expect(page.getByTestId("read-only-notice")).toContainText("Start an update to change it");
  await expect(page.getByTestId("update-banner")).toHaveCount(0);
  await expect(page.getByLabel("Title")).toBeDisabled();
  await expect(page.getByTestId("save-actions")).toHaveCount(0);
  await page.getByRole("tab", { name: "Outline" }).click();
  await expect(page.getByRole("button", { name: "Add section" })).toHaveCount(0);

  // Start update: the banner says learners still see the published version, and the editor opens.
  await page.getByTestId("start-update").click();
  await expect(page.getByTestId("update-banner")).toContainText("Learners still see the published version");
  await expect(page.getByTestId("update-badge")).toBeVisible();
  await expect(page.getByTestId("read-only-notice")).toHaveCount(0);

  // Edit the details and the outline inside the update, then the title again: the version moves with each change, and
  // the page keeps up (no stale-version error from this tab's own work).
  await page.getByRole("button", { name: "Add section" }).click();
  await page.getByLabel("New section").fill("Extra section");
  await page.getByRole("button", { name: "Add section" }).last().click();
  await expect(page.getByTestId("section-2")).toContainText("Extra section");
  await page.getByRole("tab", { name: "Details" }).click();
  await page.getByLabel("Title").fill(renamed);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(renamed);

  // Learners still see the published course.
  const before = await visitorSees();
  expect(before).toContain(course.title);
  expect(before).not.toContain(renamed);
  expect(before).not.toContain("Extra section");

  // Review lists the changes in plain words.
  await page.getByTestId("update-review-link").click();
  await page.waitForURL((url) => url.pathname === `${courseUrl(course.courseId)}/review`);
  await expect(page.getByTestId("review-course-fields")).toContainText("Title");
  await expect(page.getByTestId("review-sections")).toContainText("Extra section");
  await expect(page.getByTestId("review-exam-pool")).toContainText("0 → 0 questions");
  await expect(page.getByTestId("review-file-hint")).toContainText("show as changed even when the pictures are the same");

  // Publish update: back on the course page, no banner, and now learners see the change.
  await page.getByTestId("publish-update").click();
  await page.waitForURL((url) => url.pathname === courseUrl(course.courseId));
  await expect(page.getByTestId("update-banner")).toHaveCount(0);
  await expect(page.getByTestId("read-only-notice")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(renamed);
  expect(await visitorSees()).toContain(renamed);
  expect(queryLocalDb<{ n: number }>(`select count(*) as n from course_updates where course_id = '${course.courseId}'`)[0]?.n).toBe(0);
  expect(withoutHandledConflicts(problems)).toEqual([]);
});

test("Discard asks first, then throws the update away and the course is the published one again", async ({ page, goto }) => {
  test.setTimeout(120_000);
  const suffix = `d${Date.now().toString(36)}`;
  const course = await publishLessonsOnlyCourse({ page, goto, suffix });

  await goto(`${courseUrl(course.courseId)}?tab=details`, { waitUntil: "hydration" });
  await page.getByTestId("start-update").click();
  await expect(page.getByTestId("update-banner")).toBeVisible();
  await page.getByLabel("Title").fill(`${course.title} (discarded)`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${course.title} (discarded)`);

  // The author list shows the open update.
  await goto("/author", { waitUntil: "hydration" });
  // The list shows the published course, so its title is still the old one.
  const row = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: course.title, exact: true }) });
  await expect(row.getByTestId("course-has-update")).toBeVisible();
  await row.getByRole("link", { name: course.title, exact: true }).click();

  // Cancel keeps it; confirm discards it.
  await page.getByTestId("update-discard").click();
  await expect(page.getByRole("dialog")).toContainText("Discard this update?");
  await page.getByTestId("confirm-cancel").click();
  await expect(page.getByTestId("update-banner")).toBeVisible();
  expect(queryLocalDb<{ n: number }>(`select count(*) as n from course_updates where course_id = '${course.courseId}'`)[0]?.n).toBe(1);
  await page.getByTestId("update-discard").click();
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByTestId("update-banner")).toHaveCount(0);
  await expect(page.getByTestId("read-only-notice")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(course.title);
  expect(queryLocalDb<{ n: number }>(`select count(*) as n from course_updates where course_id = '${course.courseId}'`)[0]?.n).toBe(0);
});

test("a save made in a second tab makes Publish update reload the review instead of publishing what was not seen", async ({ page, goto, context }) => {
  test.setTimeout(150_000);
  const suffix = `c${Date.now().toString(36)}`;
  const course = await publishLessonsOnlyCourse({ page, goto, suffix });
  const problems = collectProblems(page);

  await goto(courseUrl(course.courseId), { waitUntil: "hydration" });
  await page.getByTestId("start-update").click();
  await expect(page.getByTestId("update-banner")).toBeVisible();
  await page.getByTestId("update-review-link").click();
  await page.waitForURL((url) => url.pathname === `${courseUrl(course.courseId)}/review`);
  await expect(page.getByTestId("review-empty")).toBeVisible();

  // Another tab saves the title in the update: the update's version moves on.
  const other = await context.newPage();
  await other.goto(`${HOST}${courseUrl(course.courseId)}?tab=details`);
  await other.getByLabel("Title").fill(`${course.title} (other tab)`);
  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other.getByRole("heading", { level: 1 })).toHaveText(`${course.title} (other tab)`);
  await other.close();

  // The first tab's review is stale: publishing is refused, the review is loaded again and shows the change.
  await page.getByTestId("publish-update").click();
  await expect(page.getByTestId("review-stale")).toContainText("changed after you opened this page");
  await expect(page.getByTestId("review-course-fields")).toContainText("Title");
  expect(queryLocalDb<{ n: number }>(`select count(*) as n from course_updates where course_id = '${course.courseId}'`)[0]?.n).toBe(1);
  expect(queryLocalDb<{ title: string }>(`select title from courses where id = '${course.courseId}'`)[0]?.title).toBe(course.title);

  // Publishing the reviewed version now works.
  await page.getByTestId("publish-update").click();
  await page.waitForURL((url) => url.pathname === courseUrl(course.courseId));
  expect(queryLocalDb<{ title: string }>(`select title from courses where id = '${course.courseId}'`)[0]?.title).toBe(`${course.title} (other tab)`);
  expect(withoutHandledConflicts(problems)).toEqual([]);
});

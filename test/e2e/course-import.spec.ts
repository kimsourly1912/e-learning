import type { Page } from "@playwright/test";
import { expect, HOST, test } from "./fixtures";
import { grantAdmin, queryLocalDb, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { signIn } from "./exam-helpers";
import { brokenCourseZip, exampleCourseZip } from "./course-zip";

// M19 part B's "done when" on the built Worker: the example course imports from the dialog as a draft whose lesson image
// shows in the preview, a broken zip lists its problems by file and creates nothing, a learner has no Import button, and
// the public check answers a POST with no Origin and no cookie. The server's own rules are in the part A tests.

const CHECK = "/api/course-format/v1/check";
const PASSWORD = "author password long enough";

type Goto = (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;

async function signInAsAuthor(options: { page: Page; goto: Goto; suffix: string }) {
  const { page, goto, suffix } = options;
  const email = `import-author-${suffix}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname === "/author");
}

interface ChooseZipOptions {
  page: Page;
  buffer: Buffer;
  name?: string;
}

async function chooseZip(options: ChooseZipOptions) {
  const { page, buffer, name = "course.zip" } = options;
  await page.getByTestId("course-import-open").click();
  await expect(page.getByRole("dialog", { name: "Import a course" })).toBeVisible();
  await page.getByTestId("course-import-file").setInputFiles({ name, mimeType: "application/zip", buffer });
}

// Other tests make courses at the same time, so "nothing was created" is checked by this test's own title.
const coursesTitled = (title: string) => queryLocalDb<{ n: number }>(`select count(*) as n from courses where title = '${title}'`)[0]!.n;

test("importing the example course opens a draft with 2 sections and 4 lessons, and a lesson image shows in the preview", async ({ page, goto }) => {
  test.setTimeout(120_000);
  const suffix = Date.now().toString(36);
  await signInAsAuthor({ page, goto, suffix });
  const rpc = rpcAs({ page, origin: HOST });
  // The example names the category "Databases": a match is by name, case ignored. A name that already exists is fine.
  grantAdmin({ email: `import-author-${suffix}@example.com` });
  await rpc.category.create({ name: "Databases", slug: `databases-${suffix}` }).catch(() => undefined);

  await chooseZip({ page, buffer: exampleCourseZip(), name: "intro-sql.zip" });
  await page.getByTestId("course-import-submit").click();
  await page.waitForURL(/\/author\/courses\/[^/]+$/);

  await expect(page.getByRole("heading", { name: "Intro to SQL" }).first()).toBeVisible();
  await expect(page.getByText("2 sections · 4 lessons")).toBeVisible();
  // The category matched, so the notice doesn't ask for one.
  await expect(page.getByTestId("course-import-notice").getByText("No category")).toHaveCount(0);

  await page.getByRole("link", { name: "What is SQL?" }).first().click();
  await expect(page.getByTestId("visual-editor")).toBeVisible();
  await page.getByTestId("preview-toggle").click();
  const image = page.getByTestId("lesson-preview").getByRole("img", { name: "A table of users with an id and a name column" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

test("a category the file names but the site doesn't have is said in a notice on the new draft", async ({ page, goto }) => {
  test.setTimeout(90_000);
  await signInAsAuthor({ page, goto, suffix: Date.now().toString(36) });

  const category = `No such category ${Date.now().toString(36)}`;
  await chooseZip({ page, buffer: exampleCourseZip({ edit: (manifest) => (manifest.category = category) }) });
  await page.getByTestId("course-import-submit").click();
  await page.waitForURL(/\/author\/courses\/[^/]+$/);
  await expect(page.getByTestId("course-import-notice")).toContainText(`No category “${category}”: pick one before publishing.`);
  // Dismissing it leaves the page as it was.
  await page.getByTestId("course-import-notice").getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("course-import-notice")).toHaveCount(0);
});

test("a broken zip lists both problems under course.json, keeps the dialog open and creates no course", async ({ page, goto }) => {
  test.setTimeout(90_000);
  const title = `Broken import ${Date.now().toString(36)}`;
  await signInAsAuthor({ page, goto, suffix: Date.now().toString(36) });

  await chooseZip({ page, buffer: brokenCourseZip(title), name: "broken.zip" });
  await page.getByTestId("course-import-submit").click();

  const dialog = page.getByRole("dialog", { name: "Import a course" });
  await expect(dialog.getByTestId("course-import-problems-title")).toContainText("2 problems in this file. Nothing was imported.");
  const group = dialog.getByTestId("course-problem-group");
  await expect(group).toHaveCount(1);
  await expect(group.getByRole("heading", { name: "course.json" })).toBeVisible();
  const problems = group.getByTestId("course-problem");
  await expect(problems).toHaveCount(2);
  await expect(problems.nth(0)).toContainText('The course: "author" isn\'t a field.');
  await expect(problems.nth(1)).toContainText("lessons/02-where.md, which isn't in the course file.");
  // A fix for each, in words, and no problem code.
  await expect(problems.nth(0)).toContainText("Remove the field, or fix its spelling");
  await expect(dialog).not.toContainText("FIELD_NOT_ALLOWED");
  expect(page.url()).toMatch(/\/author$/);

  // The author can choose a fixed file in the same dialog.
  await dialog.getByTestId("course-import-file").setInputFiles({ name: "fixed.zip", mimeType: "application/zip", buffer: exampleCourseZip() });
  await expect(dialog.getByTestId("course-import-problems-title")).toHaveCount(0);
  await dialog.getByTestId("course-import-cancel").click();
  await expect(dialog).toHaveCount(0);
  expect(coursesTitled(title)).toBe(0);
  await expect(page.getByText(title)).toHaveCount(0);
});

test("a tab opened before a lesson edit can't replace the draft over it: the conflict message shows and the edit stays", async ({ page, goto }) => {
  test.setTimeout(90_000);
  await signInAsAuthor({ page, goto, suffix: Date.now().toString(36) });
  const rpc = rpcAs({ page, origin: HOST });
  await chooseZip({ page, buffer: exampleCourseZip() });
  await page.getByTestId("course-import-submit").click();
  await page.waitForURL(/\/author\/courses\/[^/]+$/);
  await expect(page.getByText("2 sections · 4 lessons")).toBeVisible();
  const courseId = page.url().split("/").pop()!;

  // The edit is made somewhere else: this page still holds the version from before it (decision 0072).
  const course = await rpc.course.get({ id: courseId });
  const lesson = course.sections[0]!.lessons[0]!;
  await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: "Edited by hand", durationSeconds: lesson.durationSeconds });

  await page.getByTestId("course-more-actions").click();
  await page.getByTestId("course-replace-open").click();
  await page.getByTestId("confirm-accept").click();
  const dialog = page.getByRole("dialog", { name: "Replace from course file" });
  await dialog.getByTestId("course-replace-file").setInputFiles({ name: "course.zip", mimeType: "application/zip", buffer: exampleCourseZip() });
  await dialog.getByTestId("course-replace-submit").click();
  await expect(dialog.getByTestId("course-replace-result")).toContainText("This course changed in another tab or window. Nothing was replaced.");
  await dialog.getByTestId("course-replace-load-latest").click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("link", { name: "Edited by hand" }).first()).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).title).toBe("Edited by hand");
});

test("a learner has no Import course button", async ({ page, goto }) => {
  const email = `import-learner-${Date.now().toString(36)}@example.com`;
  await seedLearner({ email, password: PASSWORD });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname === "/");
  await page.goto(`${HOST}/author`);
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  await expect(page.getByTestId("course-import-open")).toHaveCount(0);
});

test("the public check answers a POST with no Origin and no cookie, for a good zip and a broken one", async ({ playwright }) => {
  const bare = await playwright.request.newContext({ baseURL: HOST, extraHTTPHeaders: { "cf-connecting-ip": "203.0.113.50" } });
  try {
    const good = await bare.post(CHECK, { headers: { "content-type": "application/zip" }, data: exampleCourseZip() });
    expect(good.status()).toBe(200);
    expect(good.headers()["cache-control"]).toBe("no-store");
    expect(await good.json()).toMatchObject({ ok: true, format: "course/v1", course: { title: "Intro to SQL", sections: 2, lessons: 4 }, problems: [] });

    const bad = await bare.post(CHECK, { headers: { "content-type": "application/zip" }, data: brokenCourseZip() });
    expect(bad.status()).toBe(200);
    expect(await bad.json()).toMatchObject({ ok: false, course: null, problems: [{ code: "FIELD_NOT_ALLOWED" }, { code: "FILE_MISSING" }] });
  } finally {
    await bare.dispose();
  }
});

test("/course-format lists the format and its check box shows the problems of a broken zip", async ({ page, request, goto }) => {
  const manifest = (await (await request.get("/course-format/v1.json")).json()) as { problems: { code: string; fix: string }[] };
  await goto("/course-format", { waitUntil: "hydration" });
  await expect(page.getByRole("heading", { level: 1, name: "Make a course with AI" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Course file format" })).toBeVisible();
  await expect(page).toHaveTitle(/Make a course with AI/);
  for (const problem of manifest.problems) await expect(page.getByTestId(`course-format-problem-${problem.code}`), problem.code).toContainText(problem.fix);
  for (const path of ["/course-format/v1.json", "/course-format/course.schema.json", "/course-format/example/course.json", "/lesson-format/SKILL.md"]) {
    await expect(page.locator(`a[href="${path}"]`).first(), path).toBeVisible();
  }

  const input = page.getByTestId("course-check-file");
  await input.setInputFiles({ name: "broken.zip", mimeType: "application/zip", buffer: brokenCourseZip() });
  await page.getByTestId("course-check-submit").click();
  const result = page.getByTestId("course-check-result");
  await expect(result).toContainText("2 problems to fix");
  await expect(result.getByTestId("course-problem")).toHaveCount(2);

  await input.setInputFiles({ name: "good.zip", mimeType: "application/zip", buffer: exampleCourseZip() });
  await page.getByTestId("course-check-submit").click();
  await expect(result).toContainText("No problems. This file can be imported.");
  await expect(result).toContainText("“Intro to SQL”: 2 sections, 4 lessons");
});

import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { rpcAs, seedAuthor } from "./author-helpers";

// M18 part B's "done when" for the editor on the built Worker: Export .md and Import .md. An exported file imports back
// to the same lesson and Save sends nothing; a file from an older version gets the 409 and "Load the latest version",
// or, with Replace anyway (M20), is loaded against the page's own version, so only a change after the page opened gets
// the 409; a file with an unknown block shows its problem and saves nothing. The public /lesson-format page is in
// lesson-format.spec.ts.

const HOST = "http://127.0.0.1:8787";
const BODY = "## Hello\n\nThe first paragraph.\n\n::tip\nA tip.\n::\n";

interface SignInOptions {
  page: Page;
  email: string;
  password: string;
}

async function signIn(options: SignInOptions) {
  const { page, email, password } = options;
  await page.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent("/author")}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/author");
}

interface DraftLessonOptions {
  page: Page;
  suffix: string;
}

/** A draft course with one document lesson holding BODY, and the author's browser tab signed in. */
async function draftLesson(options: DraftLessonOptions) {
  const { page, suffix } = options;
  const email = `file-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await signIn({ page, email, password });
  const rpc = rpcAs({ page, origin: HOST });
  let course = await rpc.course.create({ title: `File course ${suffix}` });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const lesson = await rpc.lesson.create({ type: "document", sectionId: course.sections[0]?.id ?? "", title: "Read this", durationSeconds: 90 });
  const saved = await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: lesson.title, durationSeconds: 90, description: "", documentBody: BODY });
  return { rpc, lesson: saved, url: `/author/courses/${course.id}/lessons/${lesson.id}` };
}

interface OpenLessonOptions {
  page: Page;
  url: string;
}

async function openLesson(options: OpenLessonOptions) {
  const { page, url } = options;
  await page.goto(`${HOST}${url}`);
  await expect(page.getByTestId("visual-editor")).toBeVisible();
  await expect(page.getByTestId("lesson-file-import")).toBeEnabled();
}

/** The toast, not its screen reader announcer (Nuxt UI copies the text there for a moment). */
const toast = (page: Page, text: string) => page.getByRole("region", { name: /Notifications/ }).getByText(text, { exact: true });

async function exportFile(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByTestId("lesson-file-export").click();
  const file = await download;
  const { readFile } = await import("node:fs/promises");
  return { name: file.suggestedFilename(), text: await readFile((await file.path()) ?? "", "utf8") };
}

interface ImportTextOptions {
  page: Page;
  text: string;
}

async function importText(options: ImportTextOptions) {
  const { page, text } = options;
  await page.getByTestId("lesson-file-input").setInputFiles({ name: "lesson.md", mimeType: "text/markdown", buffer: Buffer.from(text) });
  await expect(page.getByTestId("lesson-file-review")).toBeVisible();
}

/** Counts the lesson.update calls the page makes, so "Save sends nothing" is a fact about the network. */
function countUpdates(page: Page) {
  let count = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/rpc/lesson/update")) count += 1;
  });
  return () => count;
}

test("export, import the same file and Save sends nothing", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `a${Date.now().toString(36)}` });
  await openLesson({ page, url });
  const updates = countUpdates(page);

  const file = await exportFile(page);
  expect(file.name).toBe(`${lesson.slug}.md`);
  expect(file.text).toContain("format: lesson/v1");
  expect(file.text).toContain(`version: ${lesson.version}`);
  expect(file.text.endsWith(BODY)).toBe(true);

  await importText({ page, text: file.text });
  const review = page.getByTestId("lesson-file-review");
  await expect(review.getByTestId("lesson-file-row-text")).toContainText("no change");
  await expect(review.getByTestId("lesson-file-row-title")).toContainText("no change");
  await page.getByTestId("lesson-file-load").click();
  await expect(toast(page, "File loaded. Nothing is saved until you press Save.")).toBeVisible();

  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(toast(page, "No changes to save")).toBeVisible();
  expect(updates()).toBe(0);
  const after = await rpc.lesson.get({ id: lesson.id });
  expect(after.version).toBe(lesson.version);
  expect(after.documentBody).toBe(BODY);
  expect(after.durationSeconds).toBe(90);
});

test("an edited file loads unsaved and Save stores only its body, with the file's version", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `b${Date.now().toString(36)}` });
  await openLesson({ page, url });
  const file = await exportFile(page);

  const edited = file.text.replace("title: \"Read this\"", "title: \"Read this, edited\"").replace("The first paragraph.", "The edited paragraph.");
  await importText({ page, text: edited });
  await expect(page.getByTestId("lesson-file-row-title")).toContainText("Read this → Read this, edited");
  await page.getByTestId("lesson-file-load").click();
  await expect(page.getByTestId("visual-editor")).toContainText("The edited paragraph.");
  // Nothing is stored until Save.
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe(BODY);

  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(toast(page, "Lesson saved")).toBeVisible();
  const saved = await rpc.lesson.get({ id: lesson.id });
  expect(saved.title).toBe("Read this, edited");
  expect(saved.documentBody).toBe(BODY.replace("The first paragraph.", "The edited paragraph."));
  expect(saved.documentBody).not.toContain("format: lesson/v1");
  expect(saved.durationSeconds).toBe(90);
  expect(saved.version).toBeGreaterThan(lesson.version);
});

test("a file loaded into a page another save has made stale gets the 409 and Load the latest version", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `c${Date.now().toString(36)}` });
  await openLesson({ page, url });
  const file = await exportFile(page);

  // Someone else saves a newer version while this page is open, so the file still matches the page but not the lesson.
  const newer = await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: lesson.title, durationSeconds: 90, description: "", documentBody: `${BODY}\nAdded by someone else.\n` });

  await importText({ page, text: file.text.replace("The first paragraph.", "The old file's paragraph.") });
  await expect(page.getByTestId("lesson-file-stale")).toHaveCount(0);
  await page.getByTestId("lesson-file-load").click();
  await page.getByRole("button", { name: "Save lesson" }).click();

  await expect(page.getByTestId("version-conflict")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load the latest version" })).toBeVisible();
  const after = await rpc.lesson.get({ id: lesson.id });
  expect(after.version).toBe(newer.version);
  expect(after.documentBody).toContain("Added by someone else.");
  expect(after.documentBody).not.toContain("The old file's paragraph.");

  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(page.getByTestId("version-conflict")).toHaveCount(0);
  await expect(page.getByTestId("visual-editor")).toContainText("Added by someone else.");
});

test("Replace anyway loads an older file over the lesson, and a lesson changed after the page opened still gets the 409", async ({ page }) => {
  test.setTimeout(120_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `g${Date.now().toString(36)}` });
  await openLesson({ page, url });
  const file = await exportFile(page);

  // Someone else saves a newer version after the file was exported; this page opens after that.
  const newer = await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: lesson.title, durationSeconds: 90, description: "", documentBody: `${BODY}\nAdded by someone else.\n` });
  await page.reload();
  await expect(page.getByTestId("lesson-file-import")).toBeEnabled();

  // A slug line in the file is ignored, said once and quietly.
  const older = file.text.replace("format: lesson/v1", "format: lesson/v1\nslug: some-old-address").replace("The first paragraph.", "The old file's paragraph.");
  await importText({ page, text: older });
  await expect(page.getByTestId("lesson-file-review")).toContainText("This file is older than the lesson");
  await expect(page.getByTestId("lesson-file-review")).not.toContainText(/version \d/);
  // An older file can't be loaded normally (Save would always get the 409): only Cancel and Replace anyway.
  await expect(page.getByTestId("lesson-file-load")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Load into the editor" })).toHaveCount(0);
  await expect(page.getByTestId("lesson-file-cancel")).toBeVisible();
  await expect(page.getByTestId("lesson-file-slug-note")).toHaveText("The slug line is ignored: the site makes the address.");
  await expect(page.getByTestId("lesson-file-row-slug")).toHaveCount(0);
  await page.getByTestId("lesson-file-replace-anyway").click();
  await expect(page.getByTestId("visual-editor")).toContainText("The old file's paragraph.");
  // Nothing is stored until Save.
  expect((await rpc.lesson.get({ id: lesson.id })).version).toBe(newer.version);

  // The page's own version is current, so Save works and the file replaces the newer text.
  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(toast(page, "Lesson saved")).toBeVisible();
  const replaced = await rpc.lesson.get({ id: lesson.id });
  expect(replaced.version).toBeGreaterThan(newer.version);
  expect(replaced.documentBody).toContain("The old file's paragraph.");
  expect(replaced.documentBody).not.toContain("Added by someone else.");
  expect(replaced.documentBody).not.toContain("some-old-address");

  // Now the lesson changes after this page opened: the same flow gets the 409, in plain words.
  const changed = await rpc.lesson.update({ id: lesson.id, expectedVersion: replaced.version, title: lesson.title, durationSeconds: 90, description: "", documentBody: `${BODY}\nChanged after the page opened.\n` });
  await importText({ page, text: older.replace("The old file's paragraph.", "The old file's second try.") });
  await page.getByTestId("lesson-file-replace-anyway").click();
  await page.getByRole("button", { name: "Save lesson" }).click();
  const conflict = page.getByTestId("version-conflict");
  await expect(conflict).toContainText("The lesson changed after you opened this page");
  await expect(conflict).not.toContainText(/VERSION_CONFLICT|version \d/);
  const after = await rpc.lesson.get({ id: lesson.id });
  expect(after.version).toBe(changed.version);
  expect(after.documentBody).toContain("Changed after the page opened.");
});

test("a file with no version asks to replace the current text; an unknown block shows its problem and saves nothing", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `d${Date.now().toString(36)}` });
  await openLesson({ page, url });

  await importText({
    page,
    text: "---\nformat: lesson/v1\ntitle: Unknown block\n---\n\n## Chart\n\n::chart\nA chart.\n::\n",
  });
  await expect(page.getByTestId("lesson-file-review")).toContainText("This file can't tell if the lesson changed");
  await page.getByRole("button", { name: "Replace the current text" }).click();

  // The block can't open in the visual editor, so it is locked (decision 0053), with the server's problem listed.
  await expect(page.getByTestId("locked-block")).toContainText("A chart.");
  const problems = page.getByTestId("visual-problems");
  await expect(problems).toContainText('"chart" isn\'t allowed here');
  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(problems).toContainText('"chart" isn\'t allowed here');
  const after = await rpc.lesson.get({ id: lesson.id });
  expect(after.version).toBe(lesson.version);
  expect(after.documentBody).toBe(BODY);
  expect(after.title).toBe("Read this");
});

test("front matter problems show with their line and nothing is loaded", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `e${Date.now().toString(36)}` });
  await openLesson({ page, url });

  await importText({ page, text: "---\nformat: lesson/v1\ntitle: A\nauthor: Sam\nminutes: soon\n---\n\nText\n" });
  const items = page.getByTestId("lesson-file-problem");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("Line 4");
  await expect(items.nth(0)).toContainText('"author" isn\'t a lesson field');
  await expect(items.nth(1)).toContainText("Line 5");
  await expect(page.getByTestId("lesson-file-load")).toHaveCount(0);
  await page.getByTestId("lesson-file-cancel").click();
  expect((await rpc.lesson.get({ id: lesson.id })).version).toBe(lesson.version);
});

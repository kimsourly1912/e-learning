import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { GOOGLE_AD_HOSTS, withoutBlockedRequests } from "./ads-helpers";
import { rpcAs, seedAuthor, seedLearner } from "./author-helpers";

// M15 part B's "done when" on the built Worker: an author writes Markdown (a code block, a diagram, a video, an image),
// previews and saves it and a learner sees the highlighted code, the diagram, the image and a video that loads on
// click; a save with `::chart` lists the problem and saves nothing; a save from an older tab keeps the typed text.

const HOST = "http://127.0.0.1:8787";
// A 1x1 PNG, so the browser really draws the uploaded image.
const PNG_BYTES = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const CODE_MARKDOWN = [
  "## Reading",
  "",
  "The reading text.",
  "",
  "```ts [app.ts] {1}",
  "const answer: number = 42;",
  "console.log(answer);",
  "```",
  "",
  "```mermaid",
  "graph TD",
  "  A --> B",
  "```",
  "",
  "::note",
  "A note for the learner.",
  "::",
  "",
  '::video-embed{provider="youtube" id="dQw4w9WgXcQ" title="Watch the demo"}',
  "::",
  "",
].join("\n");

/** A lesson opens in the visual editor (M17); these tests are about the Markdown box, so they switch to it first. */
async function openMarkdownBox(page: Page) {
  await page.getByTestId("editor-mode-toggle").click();
  await expect(page.getByTestId("markdown-text")).toBeVisible();
}

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

async function signIn(page: Page, email: string, password: string, returnTo: string) {
  await page.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === returnTo.split("?")[0]);
}

/** A draft course with one empty document lesson, built through the author API, for the author's browser tab. */
async function draftCourse(page: Page, suffix: string) {
  const email = `md-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor(email, password);
  await signIn(page, email, password, "/author");
  const rpc = rpcAs(page, HOST);
  const title = `Markdown course ${suffix}`;
  const slug = `markdown-course-${suffix}`;
  let course = await rpc.course.create({ title, slug });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const sectionId = course.sections[0]?.id ?? "";
  const lesson = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 120 });
  return { rpc, course: { courseId: course.id, slug, title, sectionId, lessonId: lesson.id, lessonSlug: lesson.slug, lessonUrl: `/author/courses/${course.id}/lessons/${lesson.id}` } };
}

type Rpc = Awaited<ReturnType<typeof draftCourse>>["rpc"];

async function publish(rpc: Rpc, course: { courseId: string; slug: string; title: string; sectionId: string }, suffix: string) {
  const category = await rpc.category.create({ name: `Markdown ${suffix}`, slug: `markdown-${suffix}` });
  let view = await rpc.course.get({ id: course.courseId });
  view = await rpc.course.update({
    id: course.courseId,
    expectedVersion: view.version,
    title: course.title,
    slug: course.slug,
    summary: "",
    description: "",
    categoryId: category.id,
    examQuestionsPerTry: 10,
  });
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId: course.sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  await rpc.course.publish({ id: course.courseId, expectedVersion: view.version });
}

/** A learner in a fresh browser context; the players' hosts answer with an empty page and Google's ad hosts are blocked (no network in CI). */
async function learnerPage(browser: import("@playwright/test").Browser, suffix: string, lessonPath: string) {
  const email = `md-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner(email, password);
  const context: BrowserContext = await browser.newContext();
  await context.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" }));
  // A published reading is an ad page (M16): its ad script never reaches Google from a test.
  await context.route(GOOGLE_AD_HOSTS, (route) => route.abort());
  const page = await context.newPage();
  await signIn(page, email, password, lessonPath);
  return page;
}

test("an author writes Markdown, previews and saves it, and a learner sees highlighted code, a diagram, a note and a video that loads on click", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const suffix = `m${Date.now().toString(36)}`;
  const { rpc, course } = await draftCourse(page, suffix);

  await page.goto(`${HOST}${course.lessonUrl}`);
  await openMarkdownBox(page);
  await page.getByTestId("markdown-text").fill(CODE_MARKDOWN);
  // The Preview tab shows what the server keeps: highlighted code, the note and the video as a label (the author's
  // page has no player frames).
  await page.getByRole("tab", { name: "Preview" }).click();
  const preview = page.getByTestId("markdown-preview");
  await expect(preview.locator(".shiki-code")).toBeVisible();
  await expect(preview.getByText("A note for the learner.")).toBeVisible();
  await expect(preview.getByTestId("video-embed-preview")).toBeVisible();
  await expect(page.getByTestId("document-problems")).toHaveCount(0);

  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(page.getByText("Lesson saved", { exact: true })).toBeVisible();
  await publish(rpc, course, suffix);

  // A published reading has its own public page (M16); its old player address sends the browser there with a 301
  // that is kept an hour at most.
  const publicPath = `/courses/${course.slug}/${course.lessonSlug}`;
  const learner = await learnerPage(browser, suffix, publicPath);
  const problems = collectProblems(learner);
  const response = await learner.goto(`${HOST}/learn/${course.slug}/${course.lessonId}`, { waitUntil: "networkidle" });
  expect(new URL(learner.url()).pathname).toBe(publicPath);
  const redirect = await response?.request().redirectedFrom()?.response();
  expect(redirect?.status()).toBe(301);
  expect(redirect?.headers()["cache-control"]).toBe("public, max-age=3600");
  const document = learner.getByTestId("lesson-document");
  await expect(document.getByText("The reading text.")).toBeVisible();

  // Highlighted: the code has token spans with the server's colours, and the page shows more than one colour.
  await expect(document.getByTestId("code-filename")).toHaveText("app.ts");
  const tokens = document.locator(".shiki-code span[style*='--shiki-light']");
  expect(await tokens.count()).toBeGreaterThan(2);
  const colours = await tokens.evaluateAll((spans) => [...new Set(spans.map((span) => getComputedStyle(span).color))]);
  expect(colours.length).toBeGreaterThan(1);
  await expect(document.locator(".shiki-code .highlight")).toHaveCount(1);

  // The diagram is drawn in the browser; the note is a Nuxt UI prose note.
  await expect(document.getByTestId("mermaid").locator("svg")).toBeVisible({ timeout: 30_000 });
  await expect(document.getByText("A note for the learner.")).toBeVisible();

  // The video loads only after a click.
  await expect(learner.locator("iframe")).toHaveCount(0);
  await document.getByTestId("video-embed-play").click();
  await expect(learner.locator("iframe[src*='youtube-nocookie.com/embed/dQw4w9WgXcQ']")).toBeVisible();

  // No hydration warning, CSP violation or script error on the page.
  // The reading's aborted ad request logs "error: Failed to load resource: net::ERR_FAILED"; the helper takes the bare text.
  const errorsAndWarnings = withoutBlockedRequests(problems.map((problem) => problem.replace(/^error: /, "")));
  expect(errorsAndWarnings.filter((problem) => !/youtube|favicon/i.test(problem))).toEqual([]);
  await learner.context().close();
});

test("a save with ::chart lists the problem next to the text and saves nothing", async ({ page }) => {
  test.setTimeout(90_000);
  const suffix = `p${Date.now().toString(36)}`;
  const { rpc, course } = await draftCourse(page, suffix);
  await page.goto(`${HOST}${course.lessonUrl}`);
  await openMarkdownBox(page);

  await page.getByTestId("markdown-text").fill("Good text.\n\n::chart\n::\n");
  // The list appears while typing (the server's check), before any save.
  const list = page.getByTestId("document-problems");
  await expect(list).toBeVisible();
  await expect(list.getByTestId("document-problem")).toHaveCount(1);
  await expect(list).toContainText("chart");

  await page.getByRole("button", { name: "Save lesson" }).click();
  // The toast, not its screen reader announcer (Nuxt UI copies the text there for a moment).
  await expect(page.getByRole("region", { name: /Notifications/ }).getByText("nothing was saved")).toBeVisible();
  await expect(list).toContainText("ELEMENT_NOT_ALLOWED");
  // The text stays in the box, and the stored lesson is unchanged.
  await expect(page.getByTestId("markdown-text")).toHaveValue("Good text.\n\n::chart\n::\n");
  const stored = await rpc.lesson.get({ id: course.lessonId });
  expect(stored).toMatchObject({ version: 1, documentBody: "" });
});

test("a save from an older tab gets a conflict and keeps the typed Markdown", async ({ page, context }) => {
  test.setTimeout(90_000);
  const suffix = `c${Date.now().toString(36)}`;
  const { course } = await draftCourse(page, suffix);
  await page.goto(`${HOST}${course.lessonUrl}`);
  await openMarkdownBox(page);

  const older = await context.newPage();
  await older.goto(`${HOST}${course.lessonUrl}`);
  await openMarkdownBox(older);

  await page.getByTestId("markdown-text").fill("Written in the newer tab.\n");
  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(page.getByText("Lesson saved", { exact: true })).toBeVisible();

  await older.getByTestId("markdown-text").fill("A long text written in the older tab.\n");
  await older.getByRole("button", { name: "Save lesson" }).click();
  await expect(older.getByTestId("version-conflict")).toBeVisible();
  await expect(older.getByTestId("markdown-text")).toHaveValue("A long text written in the older tab.\n");

  // Loading the latest version starts the editor again: the lesson opens visually, and the Markdown box shows the same text.
  await older.getByTestId("version-conflict").getByRole("button", { name: "Load the latest version" }).click();
  await expect(older.getByTestId("visual-editor")).toContainText("Written in the newer tab.");
  await openMarkdownBox(older);
  await expect(older.getByTestId("markdown-text")).toHaveValue("Written in the newer tab.\n");
});

test("an author uploads an image, saves, and the learner sees it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const suffix = `i${Date.now().toString(36)}`;
  const { rpc, course } = await draftCourse(page, suffix);
  await page.goto(`${HOST}${course.lessonUrl}`);
  await openMarkdownBox(page);

  await page.getByTestId("markdown-text").fill("Before the picture.\n");
  await page.locator('input[type="file"][accept*="image"]').setInputFiles({ name: "pixel.png", mimeType: "image/png", buffer: PNG_BYTES });
  const text = page.getByTestId("markdown-text");
  await expect(text).toHaveValue(new RegExp(`!\\[Describe the image\\]\\(/files/lesson-images/${course.lessonId}/[0-9a-f-]{36}\\.(png|webp|jpg)\\)`));
  // The author types over the description (a save needs one).
  const withPlaceholder = await text.inputValue();
  await text.fill(withPlaceholder.replace("Describe the image", "A single pixel"));
  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(page.getByText("Lesson saved", { exact: true })).toBeVisible();
  await publish(rpc, course, suffix);

  const publicPath = `/courses/${course.slug}/${course.lessonSlug}`;
  const learner = await learnerPage(browser, suffix, publicPath);
  await learner.goto(`${HOST}${publicPath}`, { waitUntil: "networkidle" });
  const image = learner.getByTestId("lesson-document").getByRole("img", { name: "A single pixel" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await learner.context().close();
});

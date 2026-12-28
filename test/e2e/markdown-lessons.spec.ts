import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { GOOGLE_AD_HOSTS, withoutBlockedRequests } from "./ads-helpers";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";

// M15 part B's "done when" on the built Worker, with the one visual editor (decision 0053): a lesson with a code block,
// a diagram, a note and a video shows in Preview as learner, saves, and a learner sees the highlighted code, the
// diagram and a video that loads on click; an uploaded image reaches the learner. The server's refusals and the stale
// tab are in visual-editor.spec.ts.

const HOST = "http://127.0.0.1:8787";
// A 1x1 PNG, so the browser really draws the uploaded image.
const PNG_BYTES = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const CODE_MARKDOWN = [
  "## Reading",
  "",
  "The reading text.",
  "",
  "```ts [app.ts] {1}",
  "const answer: number = 42; // the answer",
  "// Print it.",
  "console.log(answer);",
  "```",
  "",
  "```mermaid",
  "graph TD",
  "  A -->|Yes| B",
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

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

interface SignInOptions {
  page: Page;
  email: string;
  password: string;
  returnTo: string;
}

async function signIn(options: SignInOptions) {
  const { page, email, password, returnTo } = options;
  await page.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === returnTo.split("?")[0]);
}

interface DraftCourseOptions {
  page: Page;
  suffix: string;
}

/** A draft course with one empty document lesson, built through the author API, for the author's browser tab. */
async function draftCourse(options: DraftCourseOptions) {
  const { page, suffix } = options;
  const email = `md-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await signIn({ page, email, password, returnTo: "/author" });
  const rpc = rpcAs({ page, origin: HOST });
  const title = `Markdown course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const sectionId = course.sections[0]?.id ?? "";
  const lesson = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 120 });
  return { rpc, course: { courseId: course.id, title, sectionId, lessonId: lesson.id, lessonUrl: `/author/courses/${course.id}/lessons/${lesson.id}` } };
}

type Rpc = Awaited<ReturnType<typeof draftCourse>>["rpc"];

interface PublishOptions {
  rpc: Rpc;
  course: { courseId: string; title: string; sectionId: string };
  suffix: string;
}

async function publish(options: PublishOptions) {
  const { rpc, course, suffix } = options;
  grantAdmin({ email: `md-author-${suffix}@example.com` });
  const category = await rpc.category.create({ name: `Markdown ${suffix}`, slug: `markdown-${suffix}` });
  let view = await rpc.course.get({ id: course.courseId });
  await rpc.course.update({
    id: course.courseId,
    expectedVersion: view.version,
    title: course.title,
    summary: "",
    description: "",
    categoryId: category.id,
    examQuestionsPerTry: 10, examEnabled: true,
  });
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId: course.sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  // Each question moved the draft's version on.
  view = await rpc.course.get({ id: course.courseId });
  await rpc.course.publish({ id: course.courseId, expectedVersion: view.version });
}

interface LearnerPageOptions {
  browser: import("@playwright/test").Browser;
  suffix: string;
  lessonPath: string;
}

/** A learner in a fresh browser context; the players' hosts answer with an empty page and Google's ad hosts are blocked (no network in CI). */
async function learnerPage(options: LearnerPageOptions) {
  const { browser, suffix, lessonPath } = options;
  const email = `md-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });
  const context: BrowserContext = await browser.newContext();
  await context.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" }));
  // A published reading is an ad page (M16): its ad script never reaches Google from a test.
  await context.route(GOOGLE_AD_HOSTS, (route) => route.abort());
  const page = await context.newPage();
  await signIn({ page, email, password, returnTo: lessonPath });
  return page;
}

test("an author's lesson shows in Preview as learner, saves from the editor, and a learner sees highlighted code, a diagram, a note and a video that loads on click", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const suffix = `m${Date.now().toString(36)}`;
  const { rpc, course } = await draftCourse({ page, suffix });
  const draft = await rpc.lesson.get({ id: course.lessonId });
  await rpc.lesson.update({ id: draft.id, expectedVersion: draft.version, title: draft.title, durationSeconds: 120, description: "", documentBody: CODE_MARKDOWN });

  await page.goto(`${HOST}${course.lessonUrl}`);
  await expect(page.getByTestId("visual-editor")).toBeVisible();
  // The author adds a line; the preview shows it before any save, as the server keeps it: highlighted code, the note
  // and the video as a label (the author's page has no player frames).
  await page.getByTestId("visual-editor").getByText("The reading text.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Read it twice.");
  await page.getByTestId("preview-toggle").click();
  const preview = page.getByTestId("lesson-preview");
  await expect(preview.getByText("The reading text. Read it twice.")).toBeVisible();
  await expect(preview.locator(".shiki-code")).toBeVisible();
  await expect(preview.getByText("A note for the learner.")).toBeVisible();
  await expect(preview.getByTestId("video-embed-preview")).toBeVisible();
  await expect(preview.getByTestId("document-problems")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(page.getByText("Lesson saved", { exact: true })).toBeVisible();
  await publish({ rpc, course, suffix });

  // A published reading has its own public page (M16); its player address sends the browser there with a 302
  // that no cache keeps (decision 0083).
  const publicPath = publicLessonPath({ courseId: course.courseId, lessonId: course.lessonId });
  const learner = await learnerPage({ browser, suffix, lessonPath: publicPath });
  const problems = collectProblems(learner);
  const response = await learner.goto(`${HOST}${playerLessonPath({ courseId: course.courseId, lessonId: course.lessonId })}`, { waitUntil: "networkidle" });
  expect(new URL(learner.url()).pathname).toBe(publicPath);
  const redirect = await response?.request().redirectedFrom()?.response();
  expect(redirect?.status()).toBe(302);
  expect(redirect?.headers()["cache-control"]).toBe("private, no-cache");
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
  // On and off a box: Mermaid hides its tooltip with a d3 transition, which throws if the bundle lacks d3-transition.
  await document.getByTestId("mermaid").locator("g.node").first().hover();
  await document.getByText("A note for the learner.").hover();
  await expect(document.getByText("A note for the learner.")).toBeVisible();
  // A click on the drawing opens it in a dialog, where the wheel zooms.
  await document.getByTestId("mermaid").locator("g.node").first().click();
  const viewer = learner.getByRole("dialog", { name: "Diagram" });
  await expect(viewer.getByTestId("mermaid-full").locator("svg")).toBeVisible();
  const percent = async () => Number.parseInt(await viewer.getByTestId("diagram-percent").innerText());
  const before = await percent();
  await viewer.getByTestId("mermaid-full").hover();
  await learner.mouse.wheel(0, -200);
  await expect.poll(percent).toBeGreaterThan(before);
  await learner.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);

  // The video loads only after a click.
  await expect(learner.locator("iframe")).toHaveCount(0);
  await document.getByTestId("video-embed-play").click();
  await expect(learner.locator("iframe[src*='youtube-nocookie.com/embed/dQw4w9WgXcQ']")).toBeVisible();

  // No hydration warning, CSP violation or script error on the page.
  // An aborted request (the video here) logs "error: Failed to load resource: net::ERR_FAILED"; the helper takes the bare text.
  const errorsAndWarnings = withoutBlockedRequests(problems.map((problem) => problem.replace(/^error: /, "")));
  expect(errorsAndWarnings.filter((problem) => !/youtube|favicon/i.test(problem))).toEqual([]);

  // Code comments, the highlighted line and the arrow's label are readable in both themes (decision 0046). Each theme
  // loads afresh, so the diagram is drawn in it. Only the code and the diagram: the rest of the page is not this test's.
  for (const scheme of ["light", "dark"] as const) {
    await learner.emulateMedia({ colorScheme: scheme });
    await learner.reload({ waitUntil: "networkidle" });
    await expect(learner.locator("html")).toHaveClass(new RegExp(scheme));
    await expect(document.getByTestId("mermaid").locator("svg")).toBeVisible({ timeout: 30_000 });
    await expect(document.getByTestId("mermaid").getByText("Yes", { exact: true })).toBeVisible();
    const { violations } = await new AxeBuilder({ page: learner }).include("[data-testid=code-block]").include("[data-testid=mermaid]").analyze();
    expect(violations.map((violation) => ({ id: violation.id, at: violation.nodes.map((node) => node.target.join(" ")) })), scheme).toEqual([]);
  }
  await learner.context().close();
});

test("an author uploads an image, saves, and the learner sees it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const suffix = `i${Date.now().toString(36)}`;
  const { rpc, course } = await draftCourse({ page, suffix });
  await page.goto(`${HOST}${course.lessonUrl}`);
  const editor = page.getByTestId("visual-editor");
  await expect(editor).toBeVisible();

  await editor.click();
  await page.keyboard.type("Before the picture.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/image");
  await page.getByRole("option", { name: "Image", exact: true }).click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("image-choose").click()]);
  await chooser.setFiles({ name: "A single pixel.png", mimeType: "image/png", buffer: PNG_BYTES });
  await page.getByTestId("picture-as-is").click();
  await expect(page.getByTestId("image-view")).toBeVisible();
  await page.getByRole("button", { name: "Save lesson" }).click();
  await expect(page.getByText("Lesson saved", { exact: true })).toBeVisible();
  await publish({ rpc, course, suffix });

  const publicPath = publicLessonPath({ courseId: course.courseId, lessonId: course.lessonId });
  const learner = await learnerPage({ browser, suffix, lessonPath: publicPath });
  await learner.goto(`${HOST}${publicPath}`, { waitUntil: "networkidle" });
  const image = learner.getByTestId("lesson-document").getByRole("img", { name: "A single pixel" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await learner.context().close();
});

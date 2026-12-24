import type { Page } from "@playwright/test";
import { courseHref } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { blockGoogleAds, withoutBlockedRequests } from "./ads-helpers";
import { grantAdmin, rpcAs, seedAuthor } from "./author-helpers";

// M6's "done when" on the built Worker: a visitor finds a published course by category and by title, opens its
// server-rendered page (outline with locks, what an account gets, "Start learning free"), sees the cover, and never
// sees a draft. The course is built through the API the author pages use.

const HOST = "http://127.0.0.1:8787";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

interface SignInAsAuthorOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
  suffix: string;
}

async function signInAsAuthor(options: SignInAsAuthorOptions) {
  const { page, goto, suffix } = options;
  const email = `catalog-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // "**/author" would also match /sign-in?returnTo=/author, before the session exists.
  await page.waitForURL((url) => url.pathname === "/author");
  return rpcAs({ page, origin: HOST });
}

test("a visitor finds a published course by category and by title, and never a draft", async ({ page, goto, browser }) => {
  test.setTimeout(120_000);
  const suffix = Date.now().toString(36);
  const rpc = await signInAsAuthor({ page, goto, suffix });

  // A published course: category, a video, a document, a cover and a pool of 20, with an open update that adds an empty quiz (private).
  grantAdmin({ email: `catalog-${suffix}@example.com` });
  const category = await rpc.category.create({ name: `Databases ${suffix}`, slug: `databases-${suffix}` });
  const title = `Catalog SQL ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Basics" });
  const sectionId = course.sections[0]?.id ?? "";
  await rpc.lesson.create({ type: "video", sectionId, title: "Welcome video", durationSeconds: 300, video: { source: "youtube", ref: "dQw4w9WgXcQ" } });
  await rpc.lesson.create({ type: "document", sectionId, title: "Reading notes", durationSeconds: 600 });
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({
    id: course.id, expectedVersion: course.version, title, summary: "Learn to query data.", description: "Tables, rows and SELECT.", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true,
  });
  course = await rpc.course.uploadCover({ id: course.id, expectedVersion: course.version, file: new File([PNG], "cover.png", { type: "image/png" }) });
  // Before publishing the cover is the author's only, and never changes under its name: their browser keeps it a year.
  const draftCover = await page.request.get(`${HOST}${course.coverUrl ?? ""}`);
  expect(draftCover.status()).toBe(200);
  expect(draftCover.headers()["cache-control"]).toBe("private, max-age=31536000, immutable");
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  // Each question moved the draft's version on.
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  // M23: a published course changes only through its private update, and an update with an empty quiz can't be
  // published. So the quiz is added in an update that stays open: visitors see nothing of it.
  await rpc.courseUpdate.start({ courseId: course.id, expectedVersion: course.liveVersion });
  await rpc.lesson.create({ type: "quiz", sectionId, title: "Empty quiz", durationSeconds: 60 });
  const coverUrl = course.coverUrl ?? "";

  // A draft that must never show.
  const draft = await rpc.course.create({ title: `Catalog draft ${suffix}` });

  // From here on: a visitor with no session.
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  const problems = collectProblems(visitor);
  await blockGoogleAds(visitor);

  // By category.
  const catalogResponse = await visitor.goto(`${HOST}/courses`);
  // e2e runs with a test AdSense id, so the catalog is an ad page: its own nonce, so the browser's cache only (0037).
  expect(catalogResponse?.headers()["cache-control"]).toBe("private, max-age=60");
  await visitor.getByRole("navigation", { name: "Categories" }).getByRole("link", { name: category.name }).click();
  await visitor.waitForURL(`**/courses?category=${category.slug}`);
  const card = visitor.getByTestId("course-card").filter({ hasText: title });
  await expect(card).toBeVisible();
  await expect(card).toContainText("2 lessons · 15 min");
  await expect(visitor.getByTestId("course-card").filter({ hasText: draft.title })).toHaveCount(0);

  // By title, typed into the search box (part of the title, other case).
  await visitor.goto(`${HOST}/courses`);
  // Typed only once the page is hydrated: Vue sets a v-model input from its state when it hydrates, so text typed into
  // the server's HTML before that is cleared, and the search then goes nowhere.
  await visitor.waitForFunction(() => (window as unknown as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.().isHydrating === false);
  await visitor.getByRole("searchbox", { name: "Search course titles" }).fill(`sql ${suffix}`.toUpperCase());
  await visitor.getByRole("searchbox", { name: "Search course titles" }).press("Enter");
  await visitor.waitForURL(/\/courses\?q=/);
  await expect(visitor.getByTestId("course-card").filter({ hasText: title })).toBeVisible();
  await expect(visitor.getByTestId("course-card")).toHaveCount(1);

  await visitor.goto(`${HOST}/courses?q=${encodeURIComponent(`draft ${suffix}`)}`);
  await expect(visitor.getByRole("heading", { name: "No courses match your search" })).toBeVisible();

  await visitor.goto(`${HOST}/courses?category=${category.slug}&q=unmatched`);
  const noMatches = visitor.getByTestId("catalog-message");
  await expect(noMatches).toContainText(`No titles match “unmatched” in ${category.name}.`);
  await expect(noMatches.locator(".iconify")).toBeVisible();
  await expect(noMatches.getByRole("link", { name: "See all courses" })).toHaveAttribute("href", "/courses");
  await noMatches.getByRole("link", { name: "Clear search" }).click();
  await visitor.waitForURL(`**/courses?category=${category.slug}`);
  await expect(card).toBeVisible();

  await visitor.goto(`${HOST}/courses?category=missing-${suffix}`);
  await expect(visitor.getByRole("heading", { name: "Category unavailable" })).toBeVisible();
  await visitor.goto(`${HOST}/courses?q=${"a".repeat(41)}`);
  await expect(visitor.getByTestId("catalog-message")).toContainText("Search with at most 40 characters");

  // The course page, rendered on the server.
  await visitor.goto(`${HOST}/courses?category=${category.slug}`);
  await visitor.getByTestId("course-card").filter({ hasText: title }).click();
  await visitor.waitForURL(`**${courseHref(course.id)}`);
  await expect(visitor.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(visitor.getByTestId("course-facts")).toHaveText("2 lessons · about 15 min");
  await expect(visitor.getByTestId("start-learning")).toHaveText("Start learning free");
  await expect(visitor.getByTestId("account-benefits")).toContainText("A certificate");
  const outline = visitor.getByTestId("course-outline");
  await expect(outline).toContainText("Welcome video");
  await expect(outline).toContainText("Reading notes");
  await expect(outline).not.toContainText("Empty quiz");
  // M16: only quizzes need an account, and this course's only quiz is in its private update, so nothing is locked.
  await expect(outline.getByTestId("lesson-locked")).toHaveCount(0);

  const html = await (await visitorContext.request.get(`${HOST}${courseHref(course.id)}`)).text();
  expect(html).toContain(title);
  expect(html).not.toContain("Sign up free to open");
  expect(html).toContain(`<link rel="canonical" href="${HOST}${courseHref(course.id)}">`);
  expect(html).toContain(`<meta property="og:image" content="${HOST}${coverUrl}">`);

  // The cover is public now; a draft's page is not found and its files stay private.
  const cover = await visitorContext.request.get(`${HOST}${coverUrl}`);
  expect(cover.status()).toBe(200);
  expect(cover.headers()["cache-control"]).toBe("public, max-age=3600");
  expect((await visitorContext.request.get(`${HOST}${courseHref(draft.id)}`)).status()).toBe(404);
  // On a phone the start button is on the first screen, above the outline; a narrow one never scrolls sideways.
  await visitor.setViewportSize({ width: 375, height: 667 });
  await visitor.goto(`${HOST}${courseHref(course.id)}`);
  const start = visitor.getByTestId("start-learning");
  await expect(start).toBeInViewport({ ratio: 1 });
  const startBox = await start.boundingBox();
  const outlineBox = await outline.boundingBox();
  expect(startBox!.y + startBox!.height).toBeLessThan(outlineBox!.y);
  await visitor.setViewportSize({ width: 320, height: 568 });
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  // The whole row opens the lesson: a press on its title, not on "Open". The click lands on the link's box over the
  // title, so it is made by position: Playwright refuses a click on text that something else covers.
  const lessonHref = await outline.getByRole("link", { name: "Open: Reading notes" }).getAttribute("href");
  const lessonTitle = outline.getByText("Reading notes", { exact: true });
  await lessonTitle.scrollIntoViewIfNeeded();
  const titleBox = await lessonTitle.boundingBox();
  await visitor.mouse.click(titleBox!.x + titleBox!.width / 2, titleBox!.y + titleBox!.height / 2);
  await visitor.waitForURL(`${HOST}${lessonHref}`);
  expect(withoutBlockedRequests(problems)).toEqual([]);
  await visitorContext.close();

  // Signed in, the same page drops the locks and the visitor prompts once it runs in the browser.
  await goto(courseHref(course.id), { waitUntil: "hydration" });
  await expect(page.getByTestId("start-learning")).toHaveText("Start learning");
  await expect(page.getByTestId("lesson-locked")).toHaveCount(0);
  await expect(page.getByTestId("account-benefits")).toHaveCount(0);
});

test("a published cover is the only file a visitor may read", async ({ request }) => {
  const response = await request.get(`${HOST}/files/covers/00000000-0000-7000-8000-000000000000/0190a8f0-0000-7000-8000-000000000000.png`);
  expect(response.status()).toBe(401);
});

test("a missing course page is a 404 that browsers don't keep for a minute", async ({ request }) => {
  // Nitro's error handler turns the route rule's cache-control into no-cache for error pages, so a course published
  // a moment later, or a passing 500, isn't served from the browser cache (decision 0023).
  const response = await request.get(`${HOST}${courseHref("01890000-0000-7000-8000-000000000000")}`, { headers: { accept: "text/html" } });
  expect(response.status()).toBe(404);
  expect(response.headers()["cache-control"] ?? "").not.toContain("max-age=60");
});

import { expect, test } from "./fixtures";
import { rpcAs, seedAuthor, seedLearner, verifyEmailLocally } from "./author-helpers";
import { HOST, publishExamCourse, signIn } from "./exam-helpers";

// Redesign group 2, part B: what the signed-in summary shows. A visitor sees none of it; a learner who started a
// course sees the header chip and avatar, the bar on the course card, "Continue learning" on home and the progress
// panel in the course page's aside. Every page makes one me.summary call.

test("signed-in extras: header chip and avatar, card bar, Continue on home, aside progress; nothing for a visitor", async ({ page, goto, browser }) => {
  test.setTimeout(150_000);
  const suffix = `u${Date.now().toString(36)}`;
  const course = await publishExamCourse(page, goto, suffix);
  const title = `Exam course ${suffix}`;

  // A visitor: no chip, no avatar image, no bar, no panel, and the aside keeps its sign-up wording.
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  await visitor.goto(`${HOST}/courses/${course.slug}`);
  await expect(visitor.getByTestId("start-learning")).toHaveText("Start learning free");
  await expect(visitor.getByTestId("header-chip")).toHaveCount(0);
  await expect(visitor.getByTestId("header-avatar")).toHaveCount(0);
  await expect(visitor.getByTestId("course-progress-panel")).toHaveCount(0);
  await visitor.goto(`${HOST}/`);
  const heroIllustration = visitor.getByTestId("home-hero-image");
  await expect(heroIllustration).toBeVisible();
  await expect(heroIllustration).toHaveAttribute("src", "/home-learning.svg");
  await heroIllustration.evaluate((image) => (image as HTMLImageElement).decode());
  await expect(visitor.getByRole("link", { name: "Browse courses" })).toHaveAttribute("href", "/courses");
  await expect(visitor.getByTestId("continue-learning-link")).toHaveCount(0);
  await visitorContext.close();

  const email = `ui-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner(email, password);
  verifyEmailLocally(email);
  const context = await browser.newContext();
  const learner = await context.newPage();
  await learner.goto(`${HOST}/sign-in?returnTo=/my-learning`);
  await signIn(learner, email, password);
  await learner.waitForURL((url) => url.pathname === "/my-learning");

  const rpc = rpcAs(learner, HOST);
  const profile = await rpc.profile.get();
  const [first, second] = course.lessonIds;
  await rpc.learn.openLesson({ courseSlug: course.slug, lessonId: first! });
  await rpc.progress.completeDocument({ lessonId: first! });

  // Catalog: the started course has an orange bar; the page asks for the summary once; the header shows the chip and
  // the preset's avatar.
  const summaryCalls: string[] = [];
  learner.on("request", (request) => {
    if (request.url().includes("/rpc/me/summary")) summaryCalls.push(request.url());
  });
  await learner.goto(`${HOST}/courses?q=${encodeURIComponent(title)}`);
  const card = learner.getByTestId("course-card").filter({ hasText: title });
  await expect(card.getByTestId("course-progress")).toBeVisible();
  await expect(learner.getByTestId("header-streak")).toHaveText("1");
  await expect(learner.getByTestId("header-points")).toContainText("pts");
  await expect(learner.getByTestId("header-avatar")).toHaveAttribute("src", `/avatars/${profile.avatarId}.svg`);
  expect(summaryCalls).toHaveLength(1);

  // Home: "Continue learning" opens the lesson the server says to resume, with a full page load. Both lessons are
  // readings, so the server sends their player address on to the public page (M16, a 301).
  const summary = await rpc.me.summary({ courseSlugs: [course.slug] });
  if (!summary.signedIn) throw new Error("expected a signed-in summary");
  const resumeId = summary.courses[0]!.continueLessonId;
  expect(resumeId).toBeTruthy();
  const resumePath = `/courses/${course.slug}/${course.lessonSlugs[course.lessonIds.indexOf(resumeId!)]}`;
  await learner.goto(`${HOST}/`);
  await expect(learner.getByTestId("continue-learning-title")).toHaveText(title);
  await expect(learner.getByTestId("home-hero-image")).toHaveCount(0);
  await expect(learner.getByTestId("continue-learning-percent")).toHaveText("50% done");
  await expect(learner.getByTestId("home-streak")).toContainText("Streak: 1 day");
  await expect(learner.getByTestId("continue-learning-link")).toHaveAttribute("href", resumePath);
  // TEMP DEBUG (fix-main-after-m16): what the course page asks and gets.
  const debugLines: string[] = [];
  learner.on("request", (request) => {
    if (/\/rpc\/|get-session/.test(request.url())) debugLines.push(`req ${request.url()} ${request.postData() ?? ""}`);
  });
  learner.on("response", async (response) => {
    if (/\/rpc\/|get-session/.test(response.url())) {
      debugLines.push(`res ${response.status()} ${response.url()} ${(await response.text().catch(() => "?")).slice(0, 400)}`);
    }
  });
  learner.on("console", (message) => debugLines.push(`console ${message.type()} ${message.text()}`));
  await learner.addInitScript(() => {
    console.log(`page start ${location.pathname} hint=${localStorage.getItem("auth:signed-in")}`);
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key: string) {
      console.log(`hint removed ${location.pathname} ${key} ${new Error("at").stack?.split("\n").slice(1, 6).join(" | ")}`);
      return remove.call(this, key);
    };
  });
  await learner.getByTestId("continue-learning-link").click();
  await learner.waitForURL(`${HOST}${resumePath}`);

  // Course page aside: counts and exam state, then again after every lesson is done.
  debugLines.push(`lesson page settled; course page next`);
  debugLines.push(`hint before: ${await learner.evaluate(() => localStorage.getItem("auth:signed-in"))}`);
  await learner.goto(`${HOST}/courses/${course.slug}`);
  await learner.waitForTimeout(3000);
  debugLines.push(`hint after: ${await learner.evaluate(() => localStorage.getItem("auth:signed-in"))}`);
  debugLines.push(`html class: ${await learner.evaluate(() => document.documentElement.className)}`);
  debugLines.push(`aside: ${(await learner.locator("aside").first().innerText().catch(() => "?")).slice(0, 300)}`);
  console.log(`DEBUG course page\n${debugLines.join("\n")}`);
  await expect(learner.getByTestId("course-progress-count")).toHaveText("1 of 2 lessons done");
  await expect(learner.getByTestId("course-progress-exam")).toHaveText("Locked");
  await expect(learner.getByTestId("start-learning")).toHaveText("Continue learning");
  await expect(learner.getByTestId("start-learning")).toHaveAttribute("href", resumePath);

  await rpc.learn.openLesson({ courseSlug: course.slug, lessonId: second! });
  await rpc.progress.completeDocument({ lessonId: second! });
  await learner.goto(`${HOST}/courses/${course.slug}`);
  await expect(learner.getByTestId("course-progress-count")).toHaveText("2 of 2 lessons done");
  await expect(learner.getByTestId("course-progress-exam")).toHaveText("Ready");

  // No jump on load (decision 0043): with the session check held back, a reload already shows the account links from
  // the first paint, never "Sign up free". The <html> class is set before any app code runs.
  let releaseSessionCheck = () => {};
  const sessionCheckHeld = new Promise<void>((resolve) => { releaseSessionCheck = resolve; });
  await learner.route("**/api/auth/get-session**", async (route) => {
    await sessionCheckHeld;
    await route.continue();
  });
  await learner.goto(`${HOST}/courses`, { waitUntil: "commit" });
  await learner.waitForLoadState("domcontentloaded");
  expect(await learner.evaluate(() => document.documentElement.classList.contains("signed-in"))).toBe(true);
  await expect(learner.getByRole("link", { name: "My learning" })).toBeVisible();
  await expect(learner.getByRole("link", { name: "Sign up free" })).toBeHidden();
  await expect(learner.getByTestId("header-visitor")).toHaveCount(0);
  releaseSessionCheck(); // Later checks pass straight through.

  // A session that ended: the server's answer corrects the hint, and the next load shows the visitor view.
  await context.clearCookies();
  await learner.reload();
  await expect(learner.getByRole("link", { name: "Sign up free" })).toBeVisible();
  await expect(learner.getByTestId("header-member")).toHaveCount(0);
  await learner.reload({ waitUntil: "domcontentloaded" });
  expect(await learner.evaluate(() => document.documentElement.classList.contains("signed-in"))).toBe(false);
  await context.close();
});

test("home separates a loading or unavailable catalog from a successful empty result", async ({ page, goto }) => {
  await goto("/courses", { waitUntil: "hydration" });

  const pendingCatalog = Promise.withResolvers<undefined>();
  let requests = 0;
  await page.route((url) => url.pathname === "/rpc/catalog/list", async (route) => {
    requests += 1;
    if (requests === 1) {
      await pendingCatalog.promise;
      await route.fulfill({ status: 503, json: {} });
      return;
    }
    await route.fulfill({ json: { json: { categories: [], courses: [] } } });
  });

  try {
    await page.getByRole("link", { name: "E-learning", exact: true }).click();
    await expect(page.getByTestId("home-courses-loading")).toBeVisible();
    await expect(page.getByTestId("home-courses-empty")).toHaveCount(0);
  } finally {
    pendingCatalog.resolve(undefined);
  }

  const error = page.getByTestId("home-courses-error");
  await expect(error).toBeVisible();
  await expect(page.getByTestId("home-hero-image")).toBeVisible();
  await error.getByRole("button", { name: "Try again" }).click();
  const empty = page.getByTestId("home-courses-empty");
  await expect(empty.getByRole("heading", { name: "No courses available" })).toBeVisible();
  await expect(empty.locator("svg path")).toBeVisible();
  await expect(page.getByTestId("ad-unit")).toHaveCount(0);
  expect(requests).toBe(2);
});

test("the author's account sees Author area on learner pages from the first paint, never My learning", async ({ browser }) => {
  const suffix = `a${Date.now().toString(36)}`;
  const email = `ui-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor(email, password);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${HOST}/sign-in?returnTo=/courses`);
  await signIn(page, email, password);
  await page.waitForURL((url) => url.pathname === "/courses");
  // The summary's answer names the author's account and keeps the hint.
  await expect(page.getByTestId("header-author-link")).toBeVisible();
  await expect(page.getByTestId("header-learner-link")).toHaveCount(0);

  // Next load, with the summary held back: the hint alone shows Author area and hides My learning.
  await page.route((url) => url.pathname.startsWith("/rpc/me/summary"), () => {});
  await page.goto(`${HOST}/courses`);
  await expect(page.getByTestId("header-author-link")).toBeVisible();
  await expect(page.getByTestId("header-learner-link")).toBeHidden();
  await context.close();
});

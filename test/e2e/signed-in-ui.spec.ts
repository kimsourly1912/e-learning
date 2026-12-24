import { courseHref, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor, seedLearner, verifyEmailLocally } from "./author-helpers";
import { HOST, publishExamCourse, signIn } from "./exam-helpers";

// Redesign group 2, part B: what the signed-in summary shows. A visitor sees none of it; a learner who started a
// course sees the header chip and avatar, the bar on the course card, "Continue learning" on home and the progress
// panel in the course page's aside. Every page makes one me.summary call.

test("signed-in extras: header chip and avatar, card bar, Continue on home, aside progress; nothing for a visitor", async ({ page, goto, browser }) => {
  test.setTimeout(150_000);
  const suffix = `u${Date.now().toString(36)}`;
  const course = await publishExamCourse({ page, goto, suffix });
  const title = `Exam course ${suffix}`;

  // A visitor: no chip, no avatar image, no bar, no panel, and the aside keeps its sign-up wording.
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  await visitor.goto(`${HOST}${courseHref(course.courseId)}`);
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
  await seedLearner({ email, password });
  verifyEmailLocally(email);
  const context = await browser.newContext();
  const learner = await context.newPage();
  await learner.goto(`${HOST}/sign-in?returnTo=/my-learning`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === "/my-learning");

  const rpc = rpcAs({ page: learner, origin: HOST });
  const profile = await rpc.profile.get();
  const [first, second] = course.lessonIds;
  await rpc.learn.openLesson({ courseId: course.courseId, lessonId: first! });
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
  // readings, so the link is their public page.
  const summary = await rpc.me.summary({ courseIds: [course.courseId] });
  if (!summary.signedIn) throw new Error("expected a signed-in summary");
  const resumeId = summary.courses[0]!.continueLessonId;
  // The first lesson, opened last, is done: the next one.
  expect(resumeId).toBe(second);
  const resumePath = publicLessonPath({ courseId: course.courseId, lessonId: resumeId! });
  await learner.goto(`${HOST}/`);
  await expect(learner.getByTestId("continue-learning-title")).toHaveText(title);
  await expect(learner.getByTestId("home-hero-image")).toHaveCount(0);
  await expect(learner.getByTestId("continue-learning-percent")).toHaveText("50% done");
  await expect(learner.getByTestId("home-streak")).toContainText("Streak: 1 day");
  await expect(learner.getByTestId("continue-learning-link")).toHaveAttribute("href", resumePath);
  await learner.getByTestId("continue-learning-link").click();
  await learner.waitForURL(`${HOST}${resumePath}`);

  // Course page aside: counts and exam state, then again after every lesson is done.
  await learner.goto(`${HOST}${courseHref(course.courseId)}`);
  await expect(learner.getByTestId("course-progress-count")).toHaveText("1 of 2 lessons done");
  await expect(learner.getByTestId("course-progress-exam")).toHaveText("Locked");
  await expect(learner.getByTestId("start-learning")).toHaveText("Continue learning");
  await expect(learner.getByTestId("start-learning")).toHaveAttribute("href", resumePath);
  await learner.getByTestId("start-learning").click();
  await learner.waitForURL(`${HOST}${resumePath}`);

  await rpc.learn.openLesson({ courseId: course.courseId, lessonId: second! });
  await rpc.progress.completeDocument({ lessonId: second! });
  await learner.goto(`${HOST}${courseHref(course.courseId)}`);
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

test("a learner signs out from the avatar menu, and stays signed out after a reload", async ({ browser }) => {
  const email = `ui-signout-${Date.now().toString(36)}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${HOST}/sign-in?returnTo=/courses`);
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/courses");

  // The page is server-rendered: a press before the app runs is lost, so open the menu again if needed.
  const signOut = page.getByRole("menuitem", { name: "Sign out" });
  await expect(async () => {
    await page.keyboard.press("Escape");
    await page.getByTestId("account-menu").click({ timeout: 1_000 });
    await signOut.click({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await page.waitForURL((url) => url.pathname === "/");
  const signUp = page.getByRole("link", { name: "Sign up free" });
  await expect(signUp).toBeVisible();
  await page.reload();
  await expect(signUp).toBeVisible();
  await expect(page.getByTestId("account-menu")).toHaveCount(0);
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

test("an author's account sees My learning and Author area from the first paint; as an admin, no learner link", async ({ browser }) => {
  const suffix = `a${Date.now().toString(36)}`;
  const email = `ui-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${HOST}/sign-in?returnTo=/courses`);
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/courses");
  const leaderboard = page.locator("header").getByRole("link", { name: "Leaderboard", exact: true });
  await expect(page.getByTestId("header-author-link")).toBeVisible();
  await expect(page.getByTestId("header-learner-link")).toBeVisible();
  await expect(leaderboard).toBeVisible();
  await expect(page.getByTestId("header-chip")).toBeVisible();
  await expect(page.getByTestId("header-admin-link")).toHaveCount(0);

  grantAdmin({ email });
  await page.reload();
  // The summary's answer names the admin's account and keeps the hint.
  await expect(page.getByTestId("header-author-link")).toBeVisible();
  await expect(page.getByTestId("header-admin-link")).toBeVisible();
  await expect(page.getByTestId("header-learner-link")).toHaveCount(0);
  await expect(leaderboard).toHaveCount(0);
  await expect(page.getByTestId("header-chip")).toHaveCount(0);

  // Next load, with the summary held back: the hints alone give the same. The learner items are in the HTML, hidden.
  await page.route((url) => url.pathname.startsWith("/rpc/me/summary"), () => {});
  await page.goto(`${HOST}/courses`);
  await expect(page.getByTestId("header-author-link")).toBeVisible();
  await expect(page.getByTestId("header-admin-link")).toBeVisible();
  await expect(page.getByTestId("header-learner-link")).toBeHidden();
  await expect(leaderboard).toBeHidden();
  await expect(page.getByTestId("header-chip-space")).toBeHidden();
  await context.close();
});

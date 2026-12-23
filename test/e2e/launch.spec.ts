import type { Page } from "@playwright/test";
import { courseHref, examPath, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor, seedLearner, verifyEmailLocally } from "./author-helpers";
import { blockGoogleAds, blockGoogleAdsByPage, withoutBlockedRequests } from "./ads-helpers";
import { answerAll, collectProblems, HOST, signIn, withoutHandledConflicts } from "./exam-helpers";

// M14 part B on the built Worker. e2e:serve sets a test AdSense publisher id and ad unit id, so ad pages run with the
// nonce CSP (decision 0037) while everything else keeps the strict CSP.
// - Ad pages load the AdSense loader with the response's nonce; a move into a lesson or a legal page is a full page load
//   that leaves no ad script behind.
// - One flow: sign up, study, pass a quiz, pass the exam, open the verify link ("Valid"); in the whole flow, and on
//   settings and the legal pages, no ad script and no request to Google's ad hosts.
// Requests to Google are aborted, so the tests stay offline.

const DUMMY_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

interface ConsentStub {
  revocations: number;
  googlefc: unknown;
  __tcfapi: unknown;
}

/** Google's consent script, as far as the footer uses it, for a visitor the EU regulations message applies to. */
function stubGoogleConsent() {
  type Item = (() => void) | { CONSENT_API_READY?: () => void };
  type Listener = (data: { gdprApplies: boolean }, success: boolean) => void;
  const stub = window as unknown as ConsentStub;
  stub.revocations = 0;
  stub.__tcfapi = (_command: string, _version: number, listener: Listener) => listener({ gdprApplies: true }, true);
  stub.googlefc = {
    showRevocationMessage: () => {
      stub.revocations += 1;
    },
    // Google's script runs a queued item at once when it is ready, as here.
    callbackQueue: { push: (item: Item) => (typeof item === "function" ? item() : item.CONSENT_API_READY?.()) },
  };
}

interface ExpectNoAdsOptions {
  page: Page;
  label: string;
}

async function expectNoAds(options: ExpectNoAdsOptions) {
  const { page, label } = options;
  await expect(page.locator("script[src*=googlesyndication], ins.adsbygoogle, [data-testid=ad-unit]"), label).toHaveCount(0);
  await expect(page.getByTestId("consent-settings"), label).toHaveCount(0);
  expect(await page.evaluate(() => "adsbygoogle" in window), label).toBe(false);
}

interface PublishLaunchCourseOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
  suffix: string;
}

/** A published course: one document, one one-question quiz, and 20 exam questions at 10 per try. */
async function publishLaunchCourse(options: PublishLaunchCourseOptions) {
  const { page, goto, suffix } = options;
  const email = `launch-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs({ page, origin: HOST });

  grantAdmin({ email });
  const category = await rpc.category.create({ name: `Launch ${suffix}`, slug: `launch-${suffix}` });
  const title = `Launch course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Basics" });
  const sectionId = course.sections[0]?.id ?? "";
  const reading = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 60 });
  await rpc.lesson.update({
    id: reading.id,
    expectedVersion: reading.version,
    title: "Read this",
    durationSeconds: 60,
    // A diagram: Mermaid draws it in the browser, under the reading page's ad CSP (M16).
    documentBody: "The reading text.\n\n```mermaid\ngraph TD\n  A --> B\n```\n",
  });
  const quiz = await rpc.lesson.create({ type: "quiz", sectionId, title: "Check it", durationSeconds: 60 });
  await rpc.question.create({ pool: "lesson", lessonId: quiz.id, question: { type: "true_false", prompt: "A primary key may repeat.", explanation: "A primary key is unique.", correct: false } });
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { courseId: course.id, title, readingId: reading.id, quizId: quiz.id };
}

test("ad pages load AdSense with the response's nonce, and a move to a lesson or another page leaves no ad script behind", async ({ page, goto, browser }) => {
  test.setTimeout(120_000);
  const suffix = `a${Date.now().toString(36)}`;
  const course = await publishLaunchCourse({ page, goto, suffix });

  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  const problems = collectProblems(visitor);
  const googleRequests = await blockGoogleAds(visitor);
  // Google's consent script stands in here (its real one is blocked): it says the EU regulations message applies to
  // this visitor, and counts how often the message is opened again.
  await visitor.addInitScript(stubGoogleConsent);

  // A course page: the nonce CSP, a loader that carries this response's nonce, one ad box, and the consent link.
  const coursePage = await visitor.goto(`${HOST}${courseHref(course.courseId)}`, { waitUntil: "load" });
  const csp = coursePage?.headers()["content-security-policy"] ?? "";
  const nonce = /script-src 'nonce-([A-Za-z0-9+/=]+)' 'strict-dynamic'/.exec(csp)?.[1];
  expect(nonce).toBeDefined();
  const loader = visitor.locator("script[src*='adsbygoogle.js']");
  // Counted after Nuxt has hydrated: the browser's own head code must not add a second loader.
  await visitor.waitForFunction(() => (window as unknown as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.().isHydrating === false);
  await expect(loader).toHaveCount(1);
  expect(await loader.getAttribute("src")).toBe("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-0000000000000000");
  expect(await loader.evaluate((element) => (element as HTMLScriptElement).nonce)).toBe(nonce);
  await expect(visitor.locator("ins.adsbygoogle")).toHaveAttribute("data-ad-slot", "0000000000");
  await expect(visitor.getByTestId("ad-unit")).toHaveCount(1);
  await expect(visitor.getByTestId("consent-settings")).toBeVisible();
  await expect.poll(() => googleRequests.some((url) => url.includes("adsbygoogle.js"))).toBe(true);

  // The visitor opens the consent link: Google's message opens again.
  await visitor.getByTestId("consent-settings").click();
  await expect.poll(() => visitor.evaluate(() => (window as unknown as ConsentStub).revocations)).toBe(1);

  // Home and the catalog show an ad box too (this course is published, so they are not empty).
  for (const path of ["/", "/courses"]) {
    await visitor.goto(`${HOST}${path}`, { waitUntil: "load" });
    await expect(visitor.locator("script[src*='adsbygoogle.js']"), path).toHaveCount(1);
    await expect(visitor.getByTestId("ad-unit"), path).toHaveCount(1);
  }

  // Into the reading: its public page (M16) is an ad page too. The nonce CSP, a loader with this response's nonce, the
  // diagram drawn under that CSP, and one ad box, after the text.
  await visitor.goto(`${HOST}${courseHref(course.courseId)}`, { waitUntil: "load" });
  await expect(visitor.getByTestId("ad-unit")).toHaveCount(1);
  const readingPath = publicLessonPath({ courseId: course.courseId, lessonId: course.readingId });
  const readingDocument = visitor.waitForResponse((response) => response.request().resourceType() === "document" && new URL(response.url()).pathname === readingPath);
  await visitor.getByRole("link", { name: "Start learning free" }).first().click();
  const readingCsp = (await readingDocument).headers()["content-security-policy"] ?? "";
  const readingNonce = /script-src 'nonce-([A-Za-z0-9+/=]+)' 'strict-dynamic'/.exec(readingCsp)?.[1];
  expect(readingNonce).toBeDefined();
  await visitor.waitForFunction(() => (window as unknown as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.().isHydrating === false);
  await expect(loader).toHaveCount(1);
  expect(await loader.evaluate((element) => (element as HTMLScriptElement).nonce)).toBe(readingNonce);
  await expect(visitor.getByTestId("mermaid").locator("svg")).toBeVisible({ timeout: 30_000 });
  await expect(visitor.getByTestId("ad-unit")).toHaveCount(1);
  expect(await visitor.evaluate(() => {
    const text = document.querySelector("[data-testid=lesson-document]");
    const ad = document.querySelector("[data-testid=ad-unit]");
    return Boolean(text && ad && text.compareDocumentPosition(ad) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);

  // Into the quiz (the player): a full page load (the marker on `window` is gone), the strict CSP, no ad script, no
  // ad box.
  await visitor.evaluate(() => {
    (window as unknown as { marker: number }).marker = 1;
  });
  const lessonDocument = visitor.waitForResponse((response) => response.request().resourceType() === "document" && new URL(response.url()).pathname.startsWith("/learn/"));
  await visitor.getByTestId(`outline-lesson-${course.quizId}`).click();
  const lessonCsp = (await lessonDocument).headers()["content-security-policy"] ?? "";
  expect(lessonCsp).toContain("script-src 'self' ");
  expect(lessonCsp).not.toContain("nonce-");
  await expect(visitor.getByTestId(`outline-lesson-${course.readingId}`)).toBeVisible();
  expect(await visitor.evaluate(() => "marker" in window)).toBe(false);
  await expectNoAds({ page: visitor, label: "quiz after a reading" });

  // Back to the catalog, then the header link to the leaderboard (not an ad page): each a full page load with its own
  // CSP, so no ad script follows the visitor out. The legal pages keep the strict CSP too (the test below).
  const catalogDocument = visitor.waitForResponse((response) => response.request().resourceType() === "document" && new URL(response.url()).pathname === "/courses");
  await visitor.getByRole("link", { name: "Courses", exact: true }).first().click();
  expect((await catalogDocument).headers()["content-security-policy"]).toContain("'strict-dynamic'");
  await expect(visitor.getByTestId("ad-unit")).toHaveCount(1);
  const leaderboardDocument = visitor.waitForResponse((response) => response.request().resourceType() === "document" && new URL(response.url()).pathname === "/leaderboard");
  await visitor.getByRole("link", { name: "Leaderboard", exact: true }).first().click();
  expect((await leaderboardDocument).headers()["content-security-policy"]).not.toContain("nonce-");
  await expect(visitor.getByRole("heading", { name: "Leaderboard", level: 1 })).toBeVisible();
  await expectNoAds({ page: visitor, label: "leaderboard after the catalog" });

  expect(withoutBlockedRequests(problems)).toEqual([]);
  await visitorContext.close();
});

test("with no answer from Google the consent link stays hidden, and a missing course page loads no AdSense", async ({ page }) => {
  await blockGoogleAds(page);
  // Home, with Google's script blocked (as an ad blocker would, and as for a visitor outside the EU regulations, where
  // Google says the message doesn't apply): the loader is there, the consent link isn't.
  await page.goto(`${HOST}/`, { waitUntil: "load" });
  await page.waitForFunction(() => (window as unknown as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.().isHydrating === false);
  await expect(page.locator("script[src*='adsbygoogle.js']")).toHaveCount(1);
  await expect(page.getByTestId("consent-settings")).toHaveCount(0);

  // A course page that doesn't exist: a 404 with no AdSense loader and no ad box (AdSense keeps ads off error pages).
  const missing = await page.goto(`${HOST}${courseHref("01890000-0000-7000-8000-000000000000")}`, { waitUntil: "load" });
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Course not found" })).toBeVisible();
  await expect(page.locator("script[src*='adsbygoogle.js']")).toHaveCount(0);
  await expect(page.getByTestId("ad-unit")).toHaveCount(0);
});

test.describe("error page without JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 360, height: 640 } });

  test("an unknown route shows the 404 illustration and links back home", async ({ page }) => {
    await blockGoogleAds(page);
    const response = await page.goto(`${HOST}/authora`);

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.locator('main img[src="/errors/not-found.svg"]')).toHaveJSProperty("naturalWidth", 480);

    await page.getByRole("link", { name: "Go back home" }).click();
    await expect(page).toHaveURL(`${HOST}/`);
  });
});

test("the privacy policy and the terms render with the strict CSP, no errors", async ({ page, goto }) => {
  const problems = collectProblems(page);
  const googleRequests = await blockGoogleAds(page);
  for (const [path, heading] of [["/privacy", "Privacy policy"], ["/terms", "Terms of use"]] as const) {
    const response = await goto(path, { waitUntil: "hydration" });
    expect(response?.status(), path).toBe(200);
    const headers = response?.headers() ?? {};
    const csp = headers["content-security-policy"] ?? "";
    expect(csp, path).toContain("script-src 'self' ");
    expect(csp, path).not.toContain("nonce-");
    expect(csp, path).not.toContain("unsafe-eval");
    // Kept by the visitor's own browser a minute, and open to search engines in production (staging sends noindex).
    expect(headers["cache-control"], path).toBe("public, max-age=60");
    await expect(page.getByRole("heading", { name: heading, level: 1 }), path).toBeVisible();
    // Until the owner has written the text, the page says so; once written, it shows that text and no notes.
    await expect(page.getByTestId("legal-placeholder").or(page.getByTestId("legal-text")), path).toBeVisible();
    await expect(page.getByText("PLACEHOLDER"), path).toHaveCount(0);
    await expectNoAds({ page, label: path });
  }
  expect(googleRequests).toEqual([]);
  expect(problems).toEqual([]);
});

test("done when: sign up, study, pass a quiz, pass the exam and open the verify link; no ad on a quiz, the exam, verify, legal or settings page", async ({ page, goto, browser }) => {
  test.setTimeout(240_000);
  const suffix = `f${Date.now().toString(36)}`;
  const course = await publishLaunchCourse({ page, goto, suffix });

  const learnerContext = await browser.newContext();
  const learner = await learnerContext.newPage();
  const problems = collectProblems(learner);
  const googleRequests = await blockGoogleAdsByPage(learner);

  // Sign up. Turnstile's test secret still calls Cloudflare, so the real sign-up runs only with internet (CI sets
  // E2E_NETWORK=1); without it a seeded learner stands in, and the rest of the flow is the same.
  const email = `launch-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  if (process.env.E2E_NETWORK) {
    const signUp = await learnerContext.request.post(`${HOST}/api/auth/sign-up/email`, {
      headers: { origin: HOST, "content-type": "application/json", "x-captcha-response": DUMMY_TURNSTILE_TOKEN },
      data: { email, password, name: "Launch Learner" },
    });
    expect(signUp.status()).toBe(200);
    // The verification email isn't sent here: certificates wait for a verified email, so verify it the way a click would.
    verifyEmailLocally(email);
    // Signing up also signs in, and /sign-in opens for a visitor only (decision 0060).
    await learnerContext.clearCookies();
  } else {
    await seedLearner({ email, password });
  }

  // The visitor signs in from the reading and comes back to it. The reading is a public page with an ad box (M16); the
  // quiz, exam and the rest below carry none.
  const lessonPath = publicLessonPath({ courseId: course.courseId, lessonId: course.readingId });
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(lessonPath)}`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === lessonPath);

  // Study: the reading, then the quiz.
  await expect(learner.getByText("The reading text.")).toBeVisible();
  await learner.getByTestId("mark-complete").click();
  await expect(learner.getByTestId("document-done")).toBeVisible();
  // The reading is an ad page, so it may ask Google for an ad; every request is recorded with the page that made it.
  expect(googleRequests.every((request) => request.from === lessonPath)).toBe(true);
  await learner.getByTestId(`outline-lesson-${course.quizId}`).click();
  await learner.waitForURL((url) => url.pathname === playerLessonPath({ courseId: course.courseId, lessonId: course.quizId }));
  await learner.getByTestId("quiz-question-1").getByRole("radio", { name: "False" }).click();
  await learner.getByTestId("quiz-submit").click();
  await expect(learner.getByTestId("quiz-score")).toContainText("Passed: 100%");
  await expectNoAds({ page: learner, label: "quiz lesson" });
  await expect(learner.getByTestId("course-percent")).toContainText("2 of 2 done · 100%");

  // The exam: name, start, answer every question right, submit.
  await learner.getByTestId("outline-exam").click();
  await learner.waitForURL((url) => url.pathname === examPath(course.courseId));
  await learner.getByTestId("certificate-name").fill("Launch Learner");
  await learner.getByTestId("certificate-name-save").click();
  await expect(learner.getByTestId("exam-certificate-name")).toContainText("Launch Learner");
  await learner.getByTestId("exam-start").click();
  await answerAll({ page: learner, right: () => true });
  await expectNoAds({ page: learner, label: "exam" });
  await learner.getByTestId("exam-submit").click();
  await expect(learner.getByTestId("exam-certificate")).toContainText("Launch Learner");
  const certificateId = (await learner.getByTestId("exam-certificate").locator(".font-mono").innerText()).trim();

  // The verify link: "Valid", with no ad.
  await learner.goto(`${HOST}/verify/${certificateId}`);
  await expect(learner.getByTestId("verify-status")).toHaveText("Valid");
  await expect(learner.getByTestId("verify-name")).toHaveText("Launch Learner");
  await expectNoAds({ page: learner, label: "verify" });

  // Settings (signed in), and the legal pages while signed in.
  for (const path of ["/settings", "/privacy", "/terms", "/my-learning"]) {
    await learner.goto(`${HOST}${path}`);
    await expect(learner.locator("main, body").first(), path).toBeVisible();
    await expectNoAds({ page: learner, label: path });
  }

  // No page but the reading asked for an ad: not the quiz, exam, verify, settings, legal or My learning page.
  expect(googleRequests.filter((request) => request.from !== lessonPath)).toEqual([]);
  expect(withoutHandledConflicts(withoutBlockedRequests(problems))).toEqual([]);
  await learnerContext.close();
});

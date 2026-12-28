import type { BrowserContext, Page } from "@playwright/test";
import { courseHref, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { blockGoogleAds, withoutBlockedRequests } from "./ads-helpers";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { closeLessonList, openLessonList } from "./lesson-helpers";

// M8's "done when" on the built Worker: as a visitor you watch a video and see the prompt, sign up (or sign in), and
// land back on the same lesson with your progress kept; a signed-in learner's video reports progress and completes
// at 90%; a document is marked complete; My learning shows the course.
//
// CI plays videos through a stand-in for the YouTube IFrame API, served by Playwright at the real script URL (so the
// page's CSP is tested as is) and needing no network: YouTube often challenges datacenter IPs (owner's decision,
// Dec 11). The stand-in plays at 1x in real time, so the server's real-time credit is exercised as it is.
// A real unlisted video runs only with E2E_YOUTUBE=1 and E2E_YOUTUBE_VIDEO_ID (by hand, and on staging).

const HOST = "http://127.0.0.1:8787";
const VIDEO_SECONDS = 12;

const YOUTUBE_STAND_IN = `
window.YT = {
  Player: function (element, options) {
    var time = 0;
    var timer = null;
    var events = options.events || {};
    var button = document.createElement("button");
    button.textContent = "Play the stand-in video";
    button.setAttribute("data-testid", "stand-in-play");
    element.appendChild(button);
    function report(state) { if (events.onStateChange) events.onStateChange({ data: state }); }
    button.addEventListener("click", function () {
      if (timer) return;
      report(1);
      timer = setInterval(function () {
        time += 1;
        if (time >= ${VIDEO_SECONDS}) { clearInterval(timer); timer = null; report(0); }
      }, 1000);
    });
    this.getCurrentTime = function () { return time; };
    this.playVideo = function () { button.click(); };
    this.destroy = function () { if (timer) clearInterval(timer); };
    setTimeout(function () { if (events.onReady) events.onReady(); }, 0);
  },
};
setTimeout(function () { if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady(); }, 0);
`;

async function useYouTubeStandIn(context: BrowserContext) {
  await context.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: YOUTUBE_STAND_IN }));
}

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

interface PublishedCourse {
  courseId: string;
  videoId: string;
  documentId: string;
}

interface PublishCourseOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
  suffix: string;
  videoRef: string;
  videoSeconds: number;
}

/** A published course built through the author API: a 12 s YouTube video and a document, and a pool of 20. */
async function publishCourse(options: PublishCourseOptions): Promise<PublishedCourse> {
  const { page, goto, suffix, videoRef, videoSeconds } = options;
  const email = `learn-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs({ page, origin: HOST });

  grantAdmin({ email });
  const category = await rpc.category.create({ name: `Learning ${suffix}`, slug: `learning-${suffix}` });
  const title = `Player course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const sectionId = course.sections[0]?.id ?? "";
  const video = await rpc.lesson.create({ type: "video", sectionId, title: "Watch this", durationSeconds: videoSeconds, video: { source: "youtube", ref: videoRef } });
  const document = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 120 });
  await rpc.lesson.update({
    id: document.id,
    expectedVersion: document.version,
    title: "Read this",
    durationSeconds: 120,
    documentBody: "The reading text.\n",
  });
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true });
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  // Each question moved the draft's version on.
  course = await rpc.course.get({ id: course.id });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { courseId: course.id, videoId: video.id, documentId: document.id };
}

interface SignInOptions {
  page: Page;
  email: string;
  password: string;
}

async function signIn(options: SignInOptions) {
  const { page, email, password } = options;
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

interface WaitForPathOptions {
  page: Page;
  path: string;
  timeout?: number;
}

/**
 * Waits until the page itself is at `path`. A glob like `**\/learn/...` would also match the sign-in or sign-up page,
 * whose `returnTo` the router shows with plain slashes.
 */
function waitForPath(input: WaitForPathOptions) {
  const { page, path, ...options } = input;
  return page.waitForURL((url) => url.pathname === path, options);
}

interface OutlineLessonOptions {
  page: Page;
  lessonId: string;
}

/** A row of the list of lessons, once the list is open. */
function outlineLesson(options: OutlineLessonOptions) {
  const { page, lessonId } = options;
  return page.getByTestId(`outline-lesson-${lessonId}`);
}

test("the lesson pages carry a CSP that allows only the YouTube and Vimeo players", async ({ request }) => {
  const response = await request.get(playerLessonPath({ courseId: "0190a1b2-0000-7000-8000-00000000000c", lessonId: "0190a1b2-0000-7000-8000-000000000000" }));
  const csp = response.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
  expect(csp).toMatch(/script-src 'self' https:\/\/www\.youtube\.com/);
  // A page without players or ads (the catalog has the ad page CSP, decision 0037).
  const other = (await request.get("/my-learning")).headers()["content-security-policy"] ?? "";
  expect(other).toContain("frame-src 'none'");
});

test("a signed-in learner's video completes at 90% from real-time heartbeats, and a document by Mark as complete", async ({ page, goto, browser }) => {
  test.setTimeout(120_000);
  const suffix = `l${Date.now().toString(36)}`;
  const course = await publishCourse({ page, goto, suffix, videoRef: "aaaaaaaaaaa", videoSeconds: VIDEO_SECONDS });

  const email = `learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });
  const context = await browser.newContext();
  await useYouTubeStandIn(context);
  const learner = await context.newPage();
  const problems = collectProblems(learner);
  // No lesson page has ads (decision 0083); blocked all the same, so a mistake can't reach Google from here.
  await blockGoogleAds(learner);

  const lessonPath = publicLessonPath({ courseId: course.courseId, lessonId: course.videoId });
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(lessonPath)}`);
  await signIn({ page: learner, email, password });
  await waitForPath({ page: learner, path: lessonPath });
  await openLessonList(learner);
  await expect(learner.getByTestId("course-percent")).toContainText("0 of 2 done");
  await closeLessonList(learner);

  // The note says when a video counts; it goes away once the lesson is done.
  await expect(learner.getByTestId("video-90-note")).toHaveText("Counts as watched at 90%.");
  await learner.getByTestId("stand-in-play").click();
  await openLessonList(learner);
  // The video ends after 12 s; the last beat is credited only real time, which is enough for 90%.
  await expect(outlineLesson({ page: learner, lessonId: course.videoId })).toHaveAttribute("data-completed", "true", { timeout: 30_000 });
  await expect(learner.getByTestId("course-percent")).toContainText("1 of 2 done · 50%");
  await expect(learner.getByTestId("video-90-note")).toHaveCount(0);

  // The reading opens on its public page with no page load (decision 0083), and Mark as complete once the learner's
  // state loads.
  await outlineLesson({ page: learner, lessonId: course.documentId }).click();
  await waitForPath({ page: learner, path: publicLessonPath({ courseId: course.courseId, lessonId: course.documentId }) });
  await expect(learner.getByText("The reading text.")).toBeVisible();
  await openLessonList(learner);
  await expect(outlineLesson({ page: learner, lessonId: course.videoId })).toHaveAttribute("data-completed", "true");
  await closeLessonList(learner);
  // "Continue" is the lesson opened last, not the video whose last beat left with the learner.
  const rpc = rpcAs({ page: learner, origin: HOST });
  await expect.poll(async () => (await rpc.learn.myLearning()).inProgress[0]?.continueLessonId).toBe(course.documentId);
  await learner.getByTestId("mark-complete").click();
  await expect(learner.getByTestId("document-done")).toBeVisible();
  await openLessonList(learner);
  await expect(learner.getByTestId("course-percent")).toContainText("2 of 2 done · 100%");
  await closeLessonList(learner);

  await learner.getByRole("link", { name: "My learning" }).click();
  await expect(learner.getByTestId(`my-course-${course.courseId}`)).toContainText("All lessons done");
  expect(withoutBlockedRequests(problems)).toEqual([]);
  await context.close();
});

test("a visitor watches a video, gets the prompts, signs in and lands back on the lesson with the video done", async ({ page, goto, browser }) => {
  test.setTimeout(120_000);
  const suffix = `v${Date.now().toString(36)}`;
  const course = await publishCourse({ page, goto, suffix, videoRef: "bbbbbbbbbbb", videoSeconds: VIDEO_SECONDS });
  const email = `visitor-${suffix}@example.com`;
  const password = "visitor password long enough";
  await seedLearner({ email, password });

  const context = await browser.newContext();
  await useYouTubeStandIn(context);
  const visitor = await context.newPage();
  const problems = collectProblems(visitor);
  await blockGoogleAds(visitor);
  const lessonPath = publicLessonPath({ courseId: course.courseId, lessonId: course.videoId });

  // From the public course page, "Start learning free" opens the first lesson as a full page.
  await visitor.goto(`${HOST}${courseHref(course.courseId)}`);
  await visitor.getByTestId("start-learning").click();
  await waitForPath({ page: visitor, path: lessonPath });
  await expect(visitor.getByTestId("course-percent")).toHaveCount(0);

  await visitor.getByTestId("stand-in-play").click();
  // Prompt 2, only when the video ends.
  await expect(visitor.getByTestId("sign-up-prompt")).toHaveCount(0);
  await expect(visitor.getByText("Sign up free to save your progress and take the quiz.")).toBeVisible({ timeout: 30_000 });

  // Prompt 4 after a reload; once closed it stays closed on this page for this visit.
  await visitor.reload();
  const hint = visitor.getByTestId("sign-up-prompt").filter({ hasText: "You watched 1 of 1 video. Sign up free to save your progress." });
  await expect(hint).toBeVisible();
  await hint.getByRole("button", { name: "Close" }).click();
  await expect(hint).toHaveCount(0);
  await visitor.reload();
  await openLessonList(visitor);
  await expect(visitor.getByTestId("lesson-outline")).toBeVisible();
  await expect(visitor.getByTestId("sign-up-prompt")).toHaveCount(0);

  // M16: documents are open to visitors (no lock), on their public page with the sign-up card at the end.
  await outlineLesson({ page: visitor, lessonId: course.documentId }).click();
  await waitForPath({ page: visitor, path: publicLessonPath({ courseId: course.courseId, lessonId: course.documentId }) });
  await expect(visitor.getByText("The reading text.")).toBeVisible();
  await expect(visitor.getByTestId("sign-up-prompt")).toContainText("Sign up free to save your progress, take the quiz and earn a certificate.");

  // Prompt 7: sign in and come back to the video lesson, with the video carried over.
  await visitor.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(lessonPath)}`);
  await signIn({ page: visitor, email, password });
  await waitForPath({ page: visitor, path: lessonPath });
  await openLessonList(visitor);
  await expect(outlineLesson({ page: visitor, lessonId: course.videoId })).toHaveAttribute("data-completed", "true");
  await expect(visitor.getByTestId("course-percent")).toContainText("1 of 2 done");
  await closeLessonList(visitor);
  expect(await visitor.evaluate(() => localStorage.getItem("elearning:watched-videos:v1"))).toBeNull();
  expect(withoutBlockedRequests(problems)).toEqual([]);
  await context.close();
});

test.describe("with internet", () => {
  test.skip(!process.env.E2E_NETWORK, "needs internet for Turnstile siteverify (CI sets E2E_NETWORK=1)");

  test("done when: a visitor watches, sees the prompt, signs up and lands back on the same lesson with progress kept", async ({ page, goto, browser }) => {
    test.setTimeout(150_000);
    const suffix = `s${Date.now().toString(36)}`;
    const course = await publishCourse({ page, goto, suffix, videoRef: "ccccccccccc", videoSeconds: VIDEO_SECONDS });
    const context = await browser.newContext();
    await useYouTubeStandIn(context);
    const visitor = await context.newPage();
    const lessonPath = publicLessonPath({ courseId: course.courseId, lessonId: course.videoId });

    await visitor.goto(`${HOST}${lessonPath}`);
    await visitor.getByTestId("stand-in-play").click();
    const prompt = visitor.getByTestId("sign-up-prompt");
    await expect(prompt).toContainText("Sign up free to save your progress", { timeout: 30_000 });
    await prompt.getByTestId("prompt-sign-up").click();
    await waitForPath({ page: visitor, path: "/sign-up" });

    await visitor.getByLabel("Email").fill(`signup-${suffix}@example.com`);
    await visitor.getByLabel("Password").fill("sign up password long enough");
    // Cloudflare's test widget passes on its own after a moment; until then the form asks to complete the check.
    await expect(async () => {
      if (new URL(visitor.url()).pathname === "/sign-up") await visitor.getByRole("button", { name: "Sign up", exact: true }).click({ timeout: 2_000 });
      await waitForPath({ page: visitor, path: lessonPath, timeout: 3_000 });
    }).toPass({ timeout: 30_000 });

    await openLessonList(visitor);
    await expect(outlineLesson({ page: visitor, lessonId: course.videoId })).toHaveAttribute("data-completed", "true");
    await expect(visitor.getByTestId("course-percent")).toContainText("1 of 2 done");
    await context.close();
  });
});

test.describe("a real unlisted YouTube video", () => {
  const videoId = process.env.E2E_YOUTUBE_VIDEO_ID ?? "";
  const videoSeconds = Number(process.env.E2E_YOUTUBE_VIDEO_SECONDS ?? "20");
  test.skip(!process.env.E2E_YOUTUBE || !videoId, "opt-in: E2E_YOUTUBE=1 and E2E_YOUTUBE_VIDEO_ID (owner's decision, Dec 11)");

  test("reports progress and completes the lesson", async ({ page, goto, browser }) => {
    test.setTimeout(120_000 + videoSeconds * 2_000);
    const suffix = `y${Date.now().toString(36)}`;
    const course = await publishCourse({ page, goto, suffix, videoRef: videoId, videoSeconds });
    const email = `youtube-${suffix}@example.com`;
    const password = "youtube password long enough";
    await seedLearner({ email, password });
    const context = await browser.newContext();
    const learner = await context.newPage();
    const problems = collectProblems(learner);
    const lessonPath = publicLessonPath({ courseId: course.courseId, lessonId: course.videoId });

    await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(lessonPath)}`);
    await signIn({ page: learner, email, password });
    await waitForPath({ page: learner, path: lessonPath });
    await learner.frameLocator("iframe[src*='youtube-nocookie.com']").locator(".ytp-large-play-button").click();
    await openLessonList(learner);
    await expect(outlineLesson({ page: learner, lessonId: course.videoId })).toHaveAttribute("data-completed", "true", { timeout: videoSeconds * 1_000 + 60_000 });
    expect(problems.filter((problem) => problem.includes("Content Security Policy"))).toEqual([]);
    await context.close();
  });
});

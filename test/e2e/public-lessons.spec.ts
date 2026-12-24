import type { Page } from "@playwright/test";
import { courseHref, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { blockGoogleAds, withoutBlockedRequests } from "./ads-helpers";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { collectProblems, HOST, signIn } from "./exam-helpers";

// M16 part B's "done when" on the built Worker: a visitor opens a reading by its address and reads it with no
// sign-up, sees the sign-up card at the end, and comes back to the same reading after signing in (or up, with
// internet); the page has its title, description and canonical link and is in /sitemap.xml. Every lesson of the
// published course lives under /courses/ (decision 0083): a video and a quiz are noindex, their player address is a 302
// there, the course page links the reading as a plain link and locks only the quiz, moves between lessons never reload
// the page, and a move onto a lesson from any other page does.

const READING_DESCRIPTION = "How to read a table, row by row.";

interface PublicCourse {
  courseId: string;
  title: string;
  videoId: string;
  readingId: string;
  quizId: string;
}

interface PublishPublicCourseOptions {
  page: Page;
  goto: (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;
  suffix: string;
  extraVideos?: number;
}

/** A published course built through the author API: a video, a reading with a description, and a one-question quiz. */
async function publishPublicCourse(options: PublishPublicCourseOptions): Promise<PublicCourse> {
  const { page, goto, suffix, extraVideos = 0 } = options;
  const email = `public-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/author");
  const rpc = rpcAs({ page, origin: HOST });

  grantAdmin({ email });
  const category = await rpc.category.create({ name: `Public ${suffix}`, slug: `public-${suffix}` });
  const title = `Public course ${suffix}`;
  let course = await rpc.course.create({ title });
  course = await rpc.section.create({ courseId: course.id, title: "Basics" });
  const sectionId = course.sections[0]?.id ?? "";
  const video = await rpc.lesson.create({ type: "video", sectionId, title: "Watch first", durationSeconds: 30, video: { source: "youtube", ref: "ddddddddddd" } });
  const reading = await rpc.lesson.create({ type: "document", sectionId, title: "Reading tables", durationSeconds: 120 });
  await rpc.lesson.update({
    id: reading.id,
    expectedVersion: reading.version,
    title: "Reading tables",
    durationSeconds: 120,
    description: READING_DESCRIPTION,
    documentBody: "## Rows\n\nThe reading text.\n",
  });
  const quiz = await rpc.lesson.create({ type: "quiz", sectionId, title: "Check it", durationSeconds: 60 });
  await rpc.question.create({ pool: "lesson", lessonId: quiz.id, question: { type: "true_false", prompt: "A row is one record.", explanation: null, correct: true } });
  for (let n = 1; n <= extraVideos; n += 1) {
    await rpc.lesson.create({ type: "video", sectionId, title: `Practice video ${n}`, durationSeconds: 30, video: { source: "youtube", ref: "ddddddddddd" } });
  }
  for (let n = 1; n <= 20; n += 1) {
    await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  }
  course = await rpc.course.get({ id: course.id });
  course = await rpc.course.update({ id: course.id, expectedVersion: course.version, title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true });
  await rpc.course.publish({ id: course.id, expectedVersion: course.version });
  return { courseId: course.id, title, videoId: video.id, readingId: reading.id, quizId: quiz.id };
}

test("done when: a visitor reads a lesson by its address with no sign-up, sees the card at the end and comes back to it after signing in", async ({ page, goto, browser }) => {
  test.setTimeout(120_000);
  const suffix = `p${Date.now().toString(36)}`;
  const course = await publishPublicCourse({ page, goto, suffix, extraVideos: 24 });
  const readingPath = publicLessonPath({ courseId: course.courseId, lessonId: course.readingId });
  const email = `public-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });

  const context = await browser.newContext({ viewport: { width: 1200, height: 650 } });
  const visitor = await context.newPage();
  const problems = collectProblems(visitor);
  await blockGoogleAds(visitor);

  // By its address, server-rendered: the text, the title, the description and the canonical link, no sign-up asked.
  const response = await visitor.goto(`${HOST}${readingPath}`, { waitUntil: "load" });
  expect(response?.status()).toBe(200);
  await expect(visitor.getByRole("heading", { name: "Reading tables", level: 1 })).toBeVisible();
  await expect(visitor.getByTestId("lesson-document")).toContainText("The reading text.");
  await expect(visitor).toHaveTitle(`Reading tables · ${course.title}`);
  await expect(visitor.locator("link[rel=canonical]")).toHaveAttribute("href", `${HOST}${readingPath}`);
  await expect(visitor.locator("meta[name=description]")).toHaveAttribute("content", READING_DESCRIPTION);
  expect(new URL(visitor.url()).pathname).toBe(readingPath);

  // The sign-up card at the end, after the text, and no Mark as complete for a visitor.
  const card = visitor.getByTestId("sign-up-prompt");
  await expect(card).toContainText("Sign up free to save your progress, take the quiz and earn a certificate.");
  await expect(visitor.getByTestId("mark-complete")).toHaveCount(0);
  await expect(card.getByTestId("prompt-sign-up")).toHaveAttribute("href", `/sign-up?returnTo=${encodeURIComponent(readingPath)}`);

  // "I have an account" comes back to the same reading, with Mark as complete ready and nothing marked for them.
  await card.getByRole("link", { name: "I have an account" }).click();
  await visitor.waitForURL((url) => url.pathname === "/sign-in");
  await signIn({ page: visitor, email, password });
  await visitor.waitForURL((url) => url.pathname === readingPath);
  await expect(visitor.getByTestId("mark-complete")).toBeVisible();
  await expect(visitor.getByTestId(`outline-lesson-${course.readingId}`)).toHaveAttribute("data-completed", "false");
  await expect(visitor.getByTestId("sign-up-prompt")).toHaveCount(0);

  const outline = visitor.getByRole("navigation", { name: "Course outline" });
  const exam = outline.getByRole("link", { name: "Final exam" });
  await expect(outline).toBeInViewport({ ratio: 1 });
  await expect(exam).not.toBeInViewport();
  await outline.hover();
  const scrollY = await visitor.evaluate(() => window.scrollY);
  const distance = await outline.evaluate((element) => element.scrollHeight - element.clientHeight);
  expect(distance).toBeGreaterThan(0);
  await visitor.mouse.wheel(0, distance);
  await expect(exam).toBeInViewport({ ratio: 1 });
  expect(await visitor.evaluate(() => window.scrollY)).toBe(scrollY);

  // On a phone the outline is out of the page: "Lessons" opens it in a dialog, and Escape closes it.
  await visitor.setViewportSize({ width: 375, height: 650 });
  await expect(outline).toBeHidden();
  const open = visitor.getByTestId("open-lessons");
  await open.click();
  const dialog = visitor.getByRole("dialog", { name: "Lessons" });
  const dialogExam = dialog.getByRole("link", { name: "Final exam" });
  await dialogExam.scrollIntoViewIfNeeded();
  await expect(dialogExam).toBeInViewport({ ratio: 1 });
  await visitor.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();

  expect(withoutBlockedRequests(problems)).toEqual([]);
  await context.close();
});

test("the reading is in the sitemap and linked from the course page; videos and quizzes are noindex and their player address is a 302", async ({ page, goto, request }) => {
  test.setTimeout(90_000);
  const suffix = `q${Date.now().toString(36)}`;
  const course = await publishPublicCourse({ page, goto, suffix });
  const readingPath = publicLessonPath({ courseId: course.courseId, lessonId: course.readingId });

  const sitemap = await (await request.get(`${HOST}/sitemap.xml`)).text();
  expect(sitemap).toContain(`<loc>${HOST}${readingPath}</loc>`);
  expect(sitemap).not.toContain(`${HOST}${publicLessonPath({ courseId: course.courseId, lessonId: course.videoId })}<`);

  // The course page: the reading is a plain link to its public page; only the quiz is locked.
  const html = await (await request.get(`${HOST}${courseHref(course.courseId)}`)).text();
  expect(html).toContain(`href="${readingPath}"`);
  expect(html).toContain("Sign up free to take this quiz.");
  expect(html).not.toContain("Sign up free to open");

  // A video and a quiz: in the server's HTML noindex, and neither a player nor a question. The reading stays indexable.
  const NOINDEX = '<meta name="robots" content="noindex">';
  for (const lessonId of [course.videoId, course.quizId]) {
    const response = await request.get(`${HOST}${publicLessonPath({ courseId: course.courseId, lessonId })}`, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain(NOINDEX);
    expect(body).not.toContain("<iframe");
    expect(body).not.toContain("A row is one record.");
  }
  expect(await (await request.get(`${HOST}${readingPath}`)).text()).not.toContain(NOINDEX);

  // A video at its player address: a 302 to its public page that no shared cache keeps.
  const videoRedirect = await request.get(`${HOST}${playerLessonPath({ courseId: course.courseId, lessonId: course.videoId })}?from=search`, { maxRedirects: 0 });
  expect(videoRedirect.status()).toBe(302);
  expect(videoRedirect.headers()["location"]).toBe(`${publicLessonPath({ courseId: course.courseId, lessonId: course.videoId })}?from=search`);
  expect(videoRedirect.headers()["cache-control"]).toBe("private, no-cache");

  // The reading at a player address: a 302 to its public page, kept by nobody (the address changes with the course's status).
  const readingRedirect = await request.get(`${HOST}${playerLessonPath({ courseId: course.courseId, lessonId: course.readingId })}`, { maxRedirects: 0 });
  expect(readingRedirect.status()).toBe(302);
  expect(readingRedirect.headers()["location"]).toBe(readingPath);
  expect(readingRedirect.headers()["cache-control"]).toBe("private, no-cache");

  // The reading itself: the lesson CSP with the video players, no ads, and a minute in any cache.
  const readingPage = await request.get(`${HOST}${readingPath}`);
  const readingCsp = readingPage.headers()["content-security-policy"] ?? "";
  expect(readingCsp).toContain("script-src 'self' https://www.youtube.com ");
  expect(readingCsp).toContain("frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
  expect(readingCsp).not.toContain("nonce-");
  expect(readingPage.headers()["cache-control"]).toBe("public, max-age=60");
  expect(await readingPage.text()).not.toContain("adsbygoogle");

  // Unpublished: the reading's saved address goes to the player, which decides who may open it, and doesn't come back.
  const rpc = rpcAs({ page, origin: HOST });
  const live = await rpc.course.get({ id: course.courseId });
  await rpc.course.unpublish({ id: course.courseId, expectedVersion: live.liveVersion });
  const playerPath = playerLessonPath({ courseId: course.courseId, lessonId: course.readingId });
  const unpublished = await request.get(`${HOST}${readingPath}?from=mail`, { maxRedirects: 0 });
  expect(unpublished.status()).toBe(302);
  expect(unpublished.headers()["location"]).toBe(`${playerPath}?from=mail`);
  expect((await request.get(`${HOST}${playerPath}`, { maxRedirects: 0 })).status()).toBe(200);

  // A lesson that doesn't exist: a 404 with no AdSense loader.
  const missing = await request.get(`${HOST}${publicLessonPath({ courseId: course.courseId, lessonId: "01890000-0000-7000-8000-000000000000" })}`);
  expect(missing.status()).toBe(404);
  expect(await missing.text()).not.toContain("adsbygoogle");
  // The same lesson under another address shape, a slug or a mistyped id: 404 too (decision 0054).
  for (const path of [`/courses/${course.courseId}/reading-tables`, `/courses/public-course-${suffix}`, `${readingPath}x`]) {
    expect((await request.get(`${HOST}${path}`)).status(), path).toBe(404);
  }
});

test("renaming a published lesson keeps its address: the old link opens the same page with the new title", async ({ page, goto, request }) => {
  test.setTimeout(90_000);
  const suffix = `n${Date.now().toString(36)}`;
  const course = await publishPublicCourse({ page, goto, suffix });
  const readingPath = publicLessonPath({ courseId: course.courseId, lessonId: course.readingId });
  const before = await (await request.get(`${HOST}${readingPath}`)).text();
  expect(before).toContain("Reading tables");

  // The author renames the reading in a private update (M23) and publishes it: no slug lock refuses it (decision 0054).
  const rpc = rpcAs({ page, origin: HOST });
  const live = await rpc.course.get({ id: course.courseId });
  await rpc.courseUpdate.start({ courseId: course.courseId, expectedVersion: live.liveVersion });
  const reading = await rpc.lesson.get({ id: course.readingId });
  const renamed = await rpc.lesson.update({ id: reading.id, expectedVersion: reading.version, title: "Reading rows", durationSeconds: reading.durationSeconds });
  expect(renamed.title).toBe("Reading rows");
  // Until it is published, learners and visitors still get the old title.
  expect(await (await request.get(`${HOST}${readingPath}`)).text()).toContain("Reading tables");
  const update = await rpc.courseUpdate.get({ courseId: course.courseId });
  await rpc.courseUpdate.publish({ courseId: course.courseId, expectedVersion: update.version });

  const response = await request.get(`${HOST}${readingPath}`);
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("<title>Reading rows · ");
  expect(html).toContain(`<link rel="canonical" href="${HOST}${readingPath}">`);
});

test("moves between a video, a reading and a quiz never reload the page; a move onto a lesson from another page does", async ({ page, goto, browser }) => {
  test.setTimeout(90_000);
  const suffix = `r${Date.now().toString(36)}`;
  const course = await publishPublicCourse({ page, goto, suffix });
  const readingPath = publicLessonPath({ courseId: course.courseId, lessonId: course.readingId });
  const context = await browser.newContext();
  await context.route("https://www.youtube.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
  const visitor = await context.newPage();
  await blockGoogleAds(visitor);

  /** A mark on `window` lives as long as the document: gone after a page load. */
  const mark = () => visitor.evaluate(() => {
    (window as unknown as { marker: number }).marker = 1;
  });
  const isMarked = () => visitor.evaluate(() => "marker" in window);
  const readingDocument = () => visitor.waitForResponse((response) => response.request().resourceType() === "document" && new URL(response.url()).pathname === readingPath);
  const expectPlayerCsp = (csp: string | undefined) => {
    expect(csp).toContain("script-src 'self' https://www.youtube.com ");
    expect(csp).toContain("frame-src https://www.youtube-nocookie.com https://player.vimeo.com");
  };

  // From the course page (an ad page): a new document, with the lesson CSP.
  await visitor.goto(`${HOST}${courseHref(course.courseId)}`, { waitUntil: "load" });
  await mark();
  const fromCourse = readingDocument();
  await visitor.locator(`a[href="${readingPath}"]`).first().click();
  expectPlayerCsp((await fromCourse).headers()["content-security-policy"]);
  await expect(visitor.getByTestId("lesson-document")).toContainText("The reading text.");
  expect(await isMarked()).toBe(false);

  // Video, reading, quiz and back: the same document all the way, with no ad script, and every address under /courses/.
  const videoPath = publicLessonPath({ courseId: course.courseId, lessonId: course.videoId });
  const quizPath = publicLessonPath({ courseId: course.courseId, lessonId: course.quizId });
  await visitor.goto(`${HOST}${videoPath}`, { waitUntil: "load" });
  await expect(visitor.getByTestId("video-player")).toBeVisible();
  await mark();
  await visitor.getByTestId("next-lesson").click();
  await visitor.waitForURL((url) => url.pathname === readingPath);
  await expect(visitor.getByTestId("lesson-document")).toContainText("The reading text.");
  await expect(visitor.locator("meta[name=robots]")).toHaveCount(0);
  expect(await isMarked()).toBe(true);
  await visitor.getByTestId(`outline-lesson-${course.quizId}`).click();
  await visitor.waitForURL((url) => url.pathname === quizPath);
  await expect(visitor.getByTestId("sign-up-prompt")).toContainText("Sign up free to take this quiz.");
  await expect(visitor.locator("meta[name=robots]")).toHaveAttribute("content", "noindex");
  await expect(visitor.getByRole("heading", { name: "Check it", level: 1 })).toBeFocused();
  await visitor.goBack();
  await visitor.waitForURL((url) => url.pathname === readingPath);
  await expect(visitor.getByTestId("lesson-document")).toContainText("The reading text.");
  expect(await isMarked()).toBe(true);
  await expect(visitor.locator("script[src*=googlesyndication], ins.adsbygoogle, [data-testid=ad-unit]")).toHaveCount(0);

  // The browser's Back onto a lesson from a page that is no lesson: a new document, and the reading is really there.
  await visitor.locator("header").getByRole("link", { name: "Leaderboard", exact: true }).click();
  await expect(visitor.getByRole("heading", { name: "Leaderboard", level: 1 })).toBeVisible();
  const afterBack = readingDocument();
  await visitor.goBack();
  expectPlayerCsp((await afterBack).headers()["content-security-policy"]);
  await expect(visitor.getByTestId("lesson-document")).toContainText("The reading text.");
  expect(new URL(visitor.url()).pathname).toBe(readingPath);
  await context.close();
});

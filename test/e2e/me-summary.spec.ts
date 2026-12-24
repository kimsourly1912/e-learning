import type { Page } from "@playwright/test";
import { courseHref } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { rpcAs, seedLearner, verifyEmailLocally } from "./author-helpers";
import { HOST, publishExamCourse, signIn } from "./exam-helpers";

// The signed-in summary (redesign group 2, part A) on the built Worker: a visitor gets a "signed out" answer, a learner
// gets their own progress for the asked-for courses, and no answer may be stored by a cache.

test("me.summary: a visitor is signed out; a learner sees their progress, streak and points, never cached", async ({ page, goto, browser, request }) => {
  test.setTimeout(120_000);
  const suffix = `m${Date.now().toString(36)}`;
  const course = await publishExamCourse({ page, goto, suffix });

  // A visitor: 200 and signed out, not an error.
  const visitor = await request.post(`${HOST}/rpc/me/summary`, {
    headers: { origin: HOST, "content-type": "application/json" },
    data: { json: { courseIds: [course.courseId] } },
  });
  expect(visitor.status()).toBe(200);
  expect(await visitor.json()).toEqual({ json: { signedIn: false } });
  expect(visitor.headers()["cache-control"]).toBe("private, no-store");

  const email = `me-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });
  verifyEmailLocally(email);
  const context = await browser.newContext();
  const learner = await context.newPage();
  await learner.goto(`${HOST}/sign-in?returnTo=/my-learning`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === "/my-learning");
  const emptyLearning = learner.getByTestId("my-learning-empty");
  await expect(emptyLearning.getByRole("heading", { name: "Start your first course" })).toBeVisible();
  await expect(emptyLearning.getByRole("link", { name: "Browse courses" })).toHaveAttribute("href", "/courses");
  await expect(emptyLearning.locator("svg")).toBeVisible();

  // Start the course and finish one of its two readings. A seeded account has no profile row (no sign-up hook), and
  // the summary never makes one, so open it the way the settings page does.
  const rpc = rpcAs({ page: learner, origin: HOST });
  expect(await rpc.me.summary({ courseIds: [] })).toMatchObject({ signedIn: true, profile: null });
  const profile = await rpc.profile.get();
  const [first, second] = course.lessonIds;
  await rpc.learn.openLesson({ courseId: course.courseId, lessonId: first! });
  await rpc.progress.completeDocument({ lessonId: first! });

  const summary = await rpc.me.summary({ courseIds: [course.courseId, "01890000-0000-7000-8000-000000000000"] });
  expect(summary).toMatchObject({
    signedIn: true,
    points: { currentStreak: 1 },
    // Continue has moved past the finished reading.
    continueLearning: { courseId: course.courseId, lessonId: second, percentDone: 50 },
    courses: [{ courseId: course.courseId, lessonCount: 2, completedCount: 1, percentDone: 50, examStatus: "locked" }],
  });
  if (!summary.signedIn) throw new Error("expected a signed-in summary");
  expect(summary.points!.totalPoints).toBeGreaterThan(0);
  expect(summary.profile).toEqual({ nickname: profile.nickname, avatarId: profile.avatarId });

  // The same numbers as My learning, and the signed-in answer is not cacheable either.
  const myLearning = await rpc.learn.myLearning();
  expect(summary.points).toEqual({ totalPoints: myLearning.points!.totalPoints, currentStreak: myLearning.points!.currentStreak });
  const raw = await learner.request.post(`${HOST}/rpc/me/summary`, {
    headers: { origin: HOST, "content-type": "application/json" },
    data: { json: { courseIds: [] } },
  });
  expect(raw.status()).toBe(200);
  expect(raw.headers()["cache-control"]).toBe("private, no-store");

  // A certificate outage leaves the real course list available, and retry restores the missing section.
  const pendingCertificates = Promise.withResolvers<undefined>();
  await learner.route((url) => url.pathname === "/rpc/certificate/listMine", async (route) => {
    await pendingCertificates.promise;
    await route.fulfill({ status: 503, json: {} });
  }, { times: 1 });
  await learner.reload({ waitUntil: "domcontentloaded" });
  try {
    await expect(learner.getByTestId("my-learning-loading")).toBeVisible();
    await expect(emptyLearning).toHaveCount(0);
  } finally {
    pendingCertificates.resolve(undefined);
  }
  const alert = learner.getByRole("alert").filter({ hasText: "Couldn’t load your certificates" });
  await expect(alert).toBeVisible();
  await expect(learner.getByTestId(`my-course-${course.courseId}`)).toContainText("1 of 2 lessons done");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(learner.getByRole("heading", { name: "No certificates yet" })).toBeVisible();
  await expect(learner.getByTestId(`my-course-${course.courseId}`).getByRole("link", { name: "Continue" })).toBeVisible();

  // The course page ticks the finished lesson once the summary answers, and only for the learner.
  const rowOf = (on: Page, lessonId: string) => on.getByRole("listitem").filter({ has: on.getByTestId(`outline-open-${lessonId}`) });
  await learner.goto(`${HOST}${courseHref(course.courseId)}`);
  await expect(rowOf(learner, first!)).toHaveAttribute("data-completed", "true");
  await expect(learner.getByRole("link", { name: "Open: Read 1. Done" })).toBeVisible();
  await expect(rowOf(learner, second!)).toHaveAttribute("data-completed", "false");
  await context.close();

  const visitorContext = await browser.newContext();
  const visitorPage = await visitorContext.newPage();
  await visitorPage.goto(`${HOST}${courseHref(course.courseId)}`, { waitUntil: "networkidle" });
  await expect(rowOf(visitorPage, first!)).toHaveAttribute("data-completed", "false");
  await expect(visitorPage.getByRole("link", { name: "Open: Read 1", exact: true })).toBeVisible();
  await visitorContext.close();
});

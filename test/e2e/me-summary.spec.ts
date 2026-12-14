import { expect, test } from "./fixtures";
import { rpcAs, seedLearner, verifyEmailLocally } from "./author-helpers";
import { HOST, publishExamCourse, signIn } from "./exam-helpers";

// The signed-in summary (redesign group 2, part A) on the built Worker: a visitor gets a "signed out" answer, a learner
// gets their own progress for the asked-for courses, and no answer may be stored by a cache.

test("me.summary: a visitor is signed out; a learner sees their progress, streak and points, never cached", async ({ page, goto, browser, request }) => {
  test.setTimeout(120_000);
  const suffix = `m${Date.now().toString(36)}`;
  const course = await publishExamCourse(page, goto, suffix);

  // A visitor: 200 and signed out, not an error.
  const visitor = await request.post(`${HOST}/rpc/me/summary`, {
    headers: { origin: HOST, "content-type": "application/json" },
    data: { json: { courseSlugs: [course.slug] } },
  });
  expect(visitor.status()).toBe(200);
  expect(await visitor.json()).toEqual({ json: { signedIn: false } });
  expect(visitor.headers()["cache-control"]).toBe("private, no-store");

  const email = `me-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner(email, password);
  verifyEmailLocally(email);
  const context = await browser.newContext();
  const learner = await context.newPage();
  await learner.goto(`${HOST}/sign-in?returnTo=/my-learning`);
  await signIn(learner, email, password);
  await learner.waitForURL((url) => url.pathname === "/my-learning");

  // Start the course and finish one of its two readings. A seeded account has no profile row (no sign-up hook), and
  // the summary never makes one, so open it the way the settings page does.
  const rpc = rpcAs(learner, HOST);
  expect(await rpc.me.summary({ courseSlugs: [] })).toMatchObject({ signedIn: true, profile: null });
  const profile = await rpc.profile.get();
  const [first] = course.lessonIds;
  await rpc.learn.openLesson({ courseSlug: course.slug, lessonId: first! });
  await rpc.progress.completeDocument({ lessonId: first! });

  const summary = await rpc.me.summary({ courseSlugs: [course.slug, "not-a-real-course"] });
  expect(summary).toMatchObject({
    signedIn: true,
    points: { currentStreak: 1 },
    continueLearning: { slug: course.slug, lessonId: first, percentDone: 50 },
    courses: [{ slug: course.slug, lessonCount: 2, completedCount: 1, percentDone: 50, examStatus: "locked" }],
  });
  if (!summary.signedIn) throw new Error("expected a signed-in summary");
  expect(summary.points!.totalPoints).toBeGreaterThan(0);
  expect(summary.profile).toEqual({ nickname: profile.nickname, avatarId: profile.avatarId });

  // The same numbers as My learning, and the signed-in answer is not cacheable either.
  const myLearning = await rpc.learn.myLearning();
  expect(summary.points).toEqual({ totalPoints: myLearning.points!.totalPoints, currentStreak: myLearning.points!.currentStreak });
  const raw = await learner.request.post(`${HOST}/rpc/me/summary`, {
    headers: { origin: HOST, "content-type": "application/json" },
    data: { json: { courseSlugs: [] } },
  });
  expect(raw.status()).toBe(200);
  expect(raw.headers()["cache-control"]).toBe("private, no-store");
  await context.close();
});

import { expect, test } from "./fixtures";
import { rpcAs, seedLearner, verifyEmailLocally } from "./author-helpers";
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

  // Home: "Continue learning" opens the lesson the server says to resume, with a full page load.
  const summary = await rpc.me.summary({ courseSlugs: [course.slug] });
  if (!summary.signedIn) throw new Error("expected a signed-in summary");
  const resumeId = summary.courses[0]!.continueLessonId;
  expect(resumeId).toBeTruthy();
  await learner.goto(`${HOST}/`);
  await expect(learner.getByTestId("continue-learning-title")).toHaveText(title);
  await expect(learner.getByTestId("continue-learning-percent")).toHaveText("50% done");
  await expect(learner.getByTestId("home-streak")).toContainText("Streak: 1 day");
  await learner.getByTestId("continue-learning-link").click();
  await learner.waitForURL(`${HOST}/learn/${course.slug}/${resumeId}`);

  // Course page aside: counts and exam state, then again after every lesson is done.
  await learner.goto(`${HOST}/courses/${course.slug}`);
  await expect(learner.getByTestId("course-progress-count")).toHaveText("1 of 2 lessons done");
  await expect(learner.getByTestId("course-progress-exam")).toHaveText("Locked");
  await expect(learner.getByTestId("start-learning")).toHaveText("Continue learning");
  await expect(learner.getByTestId("start-learning")).toHaveAttribute("href", `/learn/${course.slug}/${resumeId}`);

  await rpc.learn.openLesson({ courseSlug: course.slug, lessonId: second! });
  await rpc.progress.completeDocument({ lessonId: second! });
  await learner.goto(`${HOST}/courses/${course.slug}`);
  await expect(learner.getByTestId("course-progress-count")).toHaveText("2 of 2 lessons done");
  await expect(learner.getByTestId("course-progress-exam")).toHaveText("Ready");
  await context.close();
});

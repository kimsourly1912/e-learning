import { examPath as examPathOf } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { queryLocalDb, rpcAs, seedLearner } from "./author-helpers";
import { answerAll, collectProblems, HOST, publishExamCourse, signIn } from "./exam-helpers";

// M13's "done when" on the built Worker: a learner with a certificate deletes their account from settings, their verify
// link shows "Certificate not found", and they are signed out. A session older than 24 hours is asked to sign in
// again first. Also: the author sees /author/stats and a learner is refused (403).

test("done when: a learner with a certificate deletes their account (after signing in again), the verify link shows not found and they are signed out", async ({ page, goto, browser }) => {
  test.setTimeout(240_000);
  const suffix = `d${Date.now().toString(36)}`;
  const course = await publishExamCourse({ page, goto, suffix });
  const password = "learner password long enough";
  const email = `delete-learner-${suffix}@example.com`;
  await seedLearner({ email, password });

  const learnerContext = await browser.newContext();
  const learner = await learnerContext.newPage();
  const problems = collectProblems(learner);
  const examPath = examPathOf(course.courseId);
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(examPath)}`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === examPath);

  // Earn a certificate: finish the lessons, set the name, pass the exam.
  for (const lessonId of course.lessonIds) await rpcAs({ page: learner, origin: HOST }).progress.completeDocument({ lessonId });
  await learner.reload();
  await learner.getByTestId("certificate-name").fill("Delete Me");
  await learner.getByTestId("certificate-name-save").click();
  await learner.getByTestId("exam-start").click();
  await answerAll({ page: learner, right: () => true });
  await learner.getByTestId("exam-submit").click();
  const certificateId = (await learner.getByTestId("exam-certificate").locator(".font-mono").innerText()).trim();

  const visitor = await (await browser.newContext()).newPage();
  const verifyResponse = await visitor.goto(`${HOST}/verify/${certificateId}`);
  await expect(visitor.getByTestId("verify-status")).toHaveText("Valid");
  // Only the visitor's own browser may keep the page (a learner's name), never a shared cache.
  expect(verifyResponse?.headers()["cache-control"]).toBe("private, max-age=60");

  await test.step("the settings page warns, reminds about the PDFs and keeps the button off until DELETE is typed", async () => {
    await learner.goto(`${HOST}/settings`);
    const section = learner.getByTestId("delete-account");
    await expect(section).toContainText("certificates");
    await expect(section.getByTestId("delete-pdf-reminder").getByRole("link")).toHaveAttribute("href", "/my-learning");
    await expect(section.getByTestId("delete-account-button")).toBeDisabled();
    await section.getByTestId("delete-confirm-input").fill("delete");
    await expect(section.getByTestId("delete-account-button")).toBeDisabled();
    await section.getByTestId("delete-confirm-input").fill("DELETE");
    await expect(section.getByTestId("delete-account-button")).toBeEnabled();
  });

  await test.step("a session that signed in over 24 hours ago is asked to sign in again, and nothing is deleted", async () => {
    const yesterday = Date.now() - 25 * 60 * 60 * 1000;
    queryLocalDb(`update session set created_at = ${yesterday} where user_id = (select id from user where email = '${email}')`);
    await learner.getByTestId("delete-account-button").click();
    await expect(learner.getByTestId("delete-error")).toContainText("Sign in again to delete your account.");
    expect(queryLocalDb<{ n: number }>(`select count(*) as n from user where email = '${email}'`)[0]?.n).toBe(1);
    await visitor.reload();
    await expect(visitor.getByTestId("verify-status")).toHaveText("Valid");
    await learner.getByTestId("delete-sign-in-link").click();
    await learner.waitForURL((url) => url.pathname === "/sign-in");
    await signIn({ page: learner, email, password });
    await learner.waitForURL((url) => url.pathname === "/settings");
  });

  await test.step("after signing in again the delete goes through, to the home page, signed out", async () => {
    await learner.getByTestId("delete-confirm-input").fill("DELETE");
    await learner.getByTestId("delete-account-button").click();
    await learner.waitForURL((url) => url.pathname === "/");
    await expect(learner.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
    // The old cookie now reads as a visitor.
    await expect(rpcAs({ page: learner, origin: HOST }).profile.get()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(queryLocalDb<{ n: number }>(`select count(*) as n from user where email = '${email}'`)[0]?.n).toBe(0);
  });

  await test.step("the verify link shows not found", async () => {
    // A new browser: the first visitor's copy of the page may be kept for a minute (max-age=60).
    const later = await (await browser.newContext()).newPage();
    const missing = await later.goto(`${HOST}/verify/${certificateId}`);
    expect(missing?.status()).toBe(404);
    await expect(later.getByRole("heading", { name: "Certificate not found" })).toBeVisible();
  });

  // Failed resource loads are left out: they don't name the host. Script errors and failed API answers other than 401/403/404 count.
  expect(problems.filter((problem) => !/40[134]|Failed to load resource/.test(problem))).toEqual([]);
});

test("the author sees the stats page; a learner and a visitor are refused", async ({ page, goto, browser }) => {
  test.setTimeout(120_000);
  const suffix = `s${Date.now().toString(36)}`;
  const course = await publishExamCourse({ page, goto, suffix });
  const authorProblems = collectProblems(page);
  const learnerEmail = `stats-learner-${suffix}@example.com`;
  await seedLearner({ email: learnerEmail, password: "learner password long enough" });

  // One learner starts the course and completes a lesson, so the numbers are not all zero.
  const learnerContext = await browser.newContext();
  const learner = await learnerContext.newPage();
  await learner.goto(`${HOST}/sign-in`);
  await signIn({ page: learner, email: learnerEmail, password: "learner password long enough" });
  await learner.waitForURL((url) => url.pathname !== "/sign-in");
  await rpcAs({ page: learner, origin: HOST }).progress.completeDocument({ lessonId: course.lessonIds[0]! });

  await goto("/author", { waitUntil: "hydration" });
  await page.getByTestId("author-tab-stats").click();
  await page.waitForURL((url) => url.pathname === "/author/stats");
  const row = page.getByTestId("stats-row").filter({ hasText: `Exam course ${suffix}` });
  await expect(row).toBeVisible();
  await expect(row).toContainText("published");
  // One learner, one lesson done, no try closed yet.
  await expect(row.getByTestId("stats-value")).toHaveText(["1", "1", "0"]);
  await expect(row.getByTestId("stats-tries")).toHaveText("No finished exam tries yet");
  await expect(page.getByTestId("stats-totals")).toBeVisible();
  await expect(page.getByText("Learners who deleted their account are not counted.")).toBeVisible();

  // A learner gets the error page, and the API answers 403.
  await learner.goto(`${HOST}/author/stats`);
  await expect(learner.getByRole("heading", { name: "Access denied" })).toBeVisible();
  await expect(rpcAs({ page: learner, origin: HOST }).stats.overview()).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  expect(authorProblems).toEqual([]);
  await learnerContext.close();
});

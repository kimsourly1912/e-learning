import { courseHref } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { blockGoogleAds, withoutBlockedRequests } from "./ads-helpers";
import { queryLocalDb, rpcAs, seedLearner } from "./author-helpers";
import { collectProblems, HOST, publishLessonsOnlyCourse, signIn, withoutHandledConflicts } from "./exam-helpers";

// M21's "done when" on the built Worker: a course with the exam off gives a certificate from its course page once
// every lesson is done, and the verify page says it was for the lessons; turning the exam on for a live course with a
// pool that is too small is refused in plain words.

test("done when: an exam-off course gives a certificate from Get certificate, and its verify page says lessons", async ({ page, goto, browser }) => {
  test.setTimeout(180_000);
  const suffix = `o${Date.now().toString(36)}`;
  const course = await publishLessonsOnlyCourse({ page, goto, suffix });
  const password = "learner password long enough";
  const email = `optional-learner-${suffix}@example.com`;
  await seedLearner({ email, password });

  const learnerContext = await browser.newContext();
  const learner = await learnerContext.newPage();
  const problems = collectProblems(learner);
  // The course page carries an ad unit; its Google hosts don't resolve here, so the blocked requests are not problems.
  await blockGoogleAds(learner);
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(courseHref(course.courseId))}`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === courseHref(course.courseId));

  // One lesson done: the certificate is locked and the progress panel has a Certificate row, no Final exam row.
  const rpc = rpcAs({ page: learner, origin: HOST });
  const [firstLesson, secondLesson] = course.lessonIds;
  await rpc.progress.completeDocument({ lessonId: firstLesson as string });
  await learner.reload();
  await expect(learner.getByTestId("course-progress-certificate")).toHaveText("Locked");
  await expect(learner.getByTestId("course-progress-exam")).toHaveCount(0);
  await expect(learner.getByTestId("get-certificate-locked")).toContainText("Finish the last lesson");

  // Every lesson done: type the name, then press Get certificate twice, quickly.
  await rpc.progress.completeDocument({ lessonId: secondLesson as string });
  await learner.reload();
  await learner.getByTestId("certificate-name").fill("Sok Dara");
  await learner.getByTestId("certificate-name-save").click();
  await expect(learner.getByTestId("get-certificate-button")).toBeVisible();
  await learner.getByTestId("get-certificate-button").dblclick();
  const link = learner.getByTestId("certificate-verify-link");
  await expect(link).toBeVisible();
  await expect(learner.getByTestId("course-progress-certificate")).toHaveText("Earned");
  const certificateId = (await link.getAttribute("href"))?.replace("/verify/", "") ?? "";
  expect(certificateId).not.toBe("");
  expect(queryLocalDb<{ n: number }>(`select count(*) as n from certificates where course_id = '${course.courseId}'`)[0]?.n).toBe(1);
  expect(queryLocalDb<{ exam_try_id: string | null }>(`select exam_try_id from certificates where id = '${certificateId}'`)[0]?.exam_try_id).toBeNull();

  // Reloading shows the same certificate, and a visitor's verify page says it was for the lessons.
  await learner.reload();
  await expect(learner.getByTestId("certificate-verify-link")).toHaveAttribute("href", `/verify/${certificateId}`);
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  await visitor.goto(`${HOST}/verify/${certificateId}`);
  await expect(visitor.getByTestId("verify-status")).toHaveText("Valid");
  await expect(visitor.getByTestId("verify-name")).toHaveText("Sok Dara");
  await expect(visitor.getByTestId("verify-earned-by")).toHaveText("for completing every lesson of");
  await expect(visitor.getByTestId("verify-course")).toHaveText(course.title);

  expect(withoutBlockedRequests(withoutHandledConflicts(problems))).toEqual([]);
  await Promise.all([learnerContext.close(), visitorContext.close()]);
});

test("done when: turning the exam on in an update is free, and publishing it with a small pool is refused in plain words", async ({ page, goto }) => {
  test.setTimeout(120_000);
  const suffix = `p${Date.now().toString(36)}`;
  const course = await publishLessonsOnlyCourse({ page, goto, suffix, poolQuestions: 3 });
  const problems = collectProblems(page);
  await goto(`/author/courses/${course.courseId}?tab=exam`, { waitUntil: "hydration" });
  // A published course is read-only until an update is started (M23).
  await expect(page.getByTestId("exam-switch")).toBeDisabled();
  await page.getByTestId("start-update").click();
  await expect(page.getByTestId("update-banner")).toBeVisible();
  const exam = page.getByTestId("exam-switch");
  await expect(exam).toHaveAttribute("aria-checked", "false");
  // Inside an update the pool size is free, as in a draft: the switch turns on.
  await exam.click();
  await expect(exam).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("update-review-link").click();
  await expect(page.getByTestId("review-problems")).toContainText("The final exam pool needs at least twice the questions per try.");
  await expect(page.getByTestId("review-exam-pool")).toContainText("3 → 3 questions");
  // Publish update is off, with the reason shown, and nothing changes for learners. (The server's COURSE_NOT_READY for
  // a race is covered by the component test.)
  await expect(page.getByTestId("publish-update")).toBeDisabled();
  await expect(page.getByTestId("publish-update-reason")).toContainText("Needs fixing");
  expect(queryLocalDb<{ exam_enabled: number }>(`select exam_enabled from courses where id = '${course.courseId}'`)[0]?.exam_enabled).toBe(0);
  expect(queryLocalDb<{ exam_enabled: number }>(`select exam_enabled from course_updates where course_id = '${course.courseId}'`)[0]?.exam_enabled).toBe(1);
  expect(withoutHandledConflicts(problems)).toEqual([]);
});

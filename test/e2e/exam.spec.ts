import { examPath as examPathOf } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { queryLocalDb, rpcAs, seedLearner } from "./author-helpers";
import { answerAll, collectProblems, HOST, publishExamCourse, signIn } from "./exam-helpers";

// M10's "done when" on the built Worker: a learner fails a try and sees section scores, then passes and sees the
// certificate, and the database holds exactly one certificate row. The exam payload holds no answers.

test("done when: a learner fails a try and sees section scores, then passes and gets exactly one certificate", async ({ page, goto, browser }) => {
  test.setTimeout(150_000);
  const suffix = `e${Date.now().toString(36)}`;
  const course = await publishExamCourse({ page, goto, suffix });
  const email = `exam-learner-${suffix}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });

  const context = await browser.newContext();
  const learner = await context.newPage();
  const problems = collectProblems(learner);
  const examPayloads: string[] = [];
  learner.on("response", async (response) => {
    if (/\/rpc\/exam\/(get|start)$/.test(response.url())) examPayloads.push(await response.text());
  });

  const examPath = examPathOf(course.courseId);
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(examPath)}`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === examPath);
  await expect(learner.getByTestId("exam-locked")).toContainText("Finish 2 more lessons");

  // Finish both readings, then the page asks for the certificate name before the first try.
  const rpc = rpcAs({ page: learner, origin: HOST });
  for (const lessonId of course.lessonIds) await rpc.progress.completeDocument({ lessonId });
  await learner.reload();
  await learner.getByTestId("certificate-name").fill("Sok Dara");
  await learner.getByTestId("certificate-name-save").click();
  await expect(learner.getByTestId("exam-certificate-name")).toContainText("Sok Dara");

  // Try 1: 2 of 10 right. Section scores, no answers.
  await learner.getByTestId("exam-start").click();
  await expect(learner.getByTestId("exam-timer")).toHaveText(/^\s*\d+:\d\d\s*$/);
  await answerAll({ page: learner, right: (position) => position <= 2 });
  await learner.getByTestId("exam-submit").click();
  await expect(learner.getByTestId("exam-score")).toContainText("Try 1 not passed: 20%");
  await expect(learner.getByTestId("exam-sections")).toContainText("Basics");
  await expect(learner.getByTestId("exam-sections")).toContainText("Joins");
  for (const payload of examPayloads) {
    for (const leak of ["\"correct\"", "answerKey", "answer_key", "questionId"]) expect(payload).not.toContain(leak);
  }

  // Try 2: all right. The certificate, and one row in the database.
  await learner.getByTestId("exam-start").click();
  await answerAll({ page: learner, right: () => true });
  await learner.getByTestId("exam-submit").click();
  await expect(learner.getByTestId("exam-certificate")).toContainText("Sok Dara");
  await expect(learner.getByTestId("exam-score")).toContainText("Passed: 100%");
  await learner.reload();
  await expect(learner.getByTestId("exam-certificate")).toBeVisible();
  await expect(learner.getByTestId("exam-start")).toHaveCount(0);

  const rows = queryLocalDb<{ full_name: string; course_title: string }>(
    `select c.full_name, c.course_title from certificates c join user u on u.id = c.user_id where u.email = '${email}'`,
  );
  expect(rows).toEqual([{ full_name: "Sok Dara", course_title: `Exam course ${suffix}` }]);
  expect(problems).toEqual([]);
  await context.close();
});

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { courseHref, examPath as examPathOf } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import { rpcAs, seedLearner } from "./author-helpers";
import { answerAll, collectProblems, HOST, publishExamCourse, signIn, withoutHandledConflicts } from "./exam-helpers";

// M11's "done when" on the built Worker: a learner passes the exam, downloads the PDF, and the QR in it opens a valid
// verify page. Also: an unknown id is a 404 "Certificate not found"; the verify page is kept out of search engines;
// another learner can't download your PDF; the name is locked after the first certificate; the admin fixes a typo
// from the learner's verify link. The QR origin is NUXT_PUBLIC_SITE_URL (e2e:serve sets it to the Worker's address).

/** Renders page 1 of the PDF with poppler (`pdftoppm`) and reads the QR code in it. */
function decodeQr(pdfPath: string) {
  const prefix = join(mkdtempSync(join(tmpdir(), "certificate-qr-")), "page");
  execFileSync("pdftoppm", ["-png", "-r", "200", "-singlefile", pdfPath, prefix]);
  const png = PNG.sync.read(readFileSync(`${prefix}.png`));
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return code?.data ?? null;
}

interface FinishLessonsOptions {
  page: Page;
  lessonIds: string[];
}

async function finishLessons(options: FinishLessonsOptions) {
  const { page, lessonIds } = options;
  const rpc = rpcAs({ page, origin: HOST });
  for (const lessonId of lessonIds) await rpc.progress.completeDocument({ lessonId });
}

test("done when: pass the exam, download the PDF, scan its QR and land on a valid verify page; then the lock, the 404 and the admin's fix", async ({ page, goto, browser }) => {
  test.setTimeout(240_000);
  const suffix = `c${Date.now().toString(36)}`;
  const first = await publishExamCourse({ page, goto, suffix });
  // Another author publishes the second course: /sign-in opens for a visitor only (decision 0060).
  // The first author is an admin by now, who can't sign in with a password again, so their session is kept for later.
  const firstAuthorSession = await page.context().storageState();
  await page.context().clearCookies();
  const second = await publishExamCourse({ page, goto, suffix: `${suffix}b` });
  const password = "learner password long enough";
  const email = `cert-learner-${suffix}@example.com`;
  const otherEmail = `cert-other-${suffix}@example.com`;
  await seedLearner({ email, password });
  await seedLearner({ email: otherEmail, password });

  const learnerContext = await browser.newContext({ acceptDownloads: true });
  const learner = await learnerContext.newPage();
  const problems = collectProblems(learner);
  const examPath = examPathOf(first.courseId);
  await learner.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent(examPath)}`);
  await signIn({ page: learner, email, password });
  await learner.waitForURL((url) => url.pathname === examPath);

  // A typo in the name: "Sok Dra". Pass the exam.
  await finishLessons({ page: learner, lessonIds: first.lessonIds });
  await learner.reload();
  await learner.getByTestId("certificate-name").fill("Sok Dra");
  await learner.getByTestId("certificate-name-save").click();
  await expect(learner.getByTestId("exam-certificate-name")).toContainText("Sok Dra");
  await learner.getByTestId("exam-start").click();
  await answerAll({ page: learner, right: () => true });
  await learner.getByTestId("exam-submit").click();
  await expect(learner.getByTestId("exam-certificate")).toContainText("Sok Dra");
  const certificateId = (await learner.getByTestId("exam-certificate").locator(".font-mono").innerText()).trim();

  // Download the PDF from the exam page and scan the QR code in it.
  const download = learner.waitForEvent("download");
  await learner.getByTestId("certificate-download").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`certificate-${certificateId}.pdf`);
  const pdfPath = join(mkdtempSync(join(tmpdir(), "certificate-pdf-")), "certificate.pdf");
  await file.saveAs(pdfPath);
  const qrUrl = decodeQr(pdfPath);
  expect(qrUrl).toBe(`${HOST}/verify/${certificateId}`);

  // A visitor (no account) opens the scanned address: a valid verify page, kept out of search engines.
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  const visitorProblems = collectProblems(visitor);
  const valid = await visitor.goto(qrUrl as string);
  expect(valid?.status()).toBe(200);
  expect(valid?.headers()["x-robots-tag"]).toBe("noindex");
  await expect(visitor.locator("meta[name=robots]")).toHaveAttribute("content", "noindex");
  await expect(visitor.getByTestId("verify-status")).toHaveText("Valid");
  await expect(visitor.getByTestId("verify-name")).toHaveText("Sok Dra");
  await expect(visitor.getByTestId("verify-course")).toHaveText(`Exam course ${suffix}`);
  await expect(visitor.getByTestId("verify-earn")).toHaveAttribute("href", courseHref(first.courseId));
  const verifyHtml = await valid?.text();
  // Nothing but the agreed fields: not the learner's email.
  expect(verifyHtml).not.toContain(email);

  // An unknown id: status 404 and "Certificate not found", also out of search engines.
  const missing = await visitor.goto(`${HOST}/verify/not-a-real-certificate-id`);
  expect(missing?.status()).toBe(404);
  expect(missing?.headers()["x-robots-tag"]).toBe("noindex");
  expect(missing?.headers()["cache-control"]).toBe("no-store");
  await expect(visitor.getByRole("heading", { name: "Certificate not found" })).toBeVisible();
  expect(visitorProblems.filter((problem) => !problem.includes("404"))).toEqual([]);

  // My learning lists the certificate with the same download and verify link.
  await learner.goto(`${HOST}/my-learning`);
  await expect(learner.getByTestId(`my-certificate-${certificateId}`)).toContainText(`Exam course ${suffix}`);
  await learner.getByTestId(`my-certificate-${certificateId}`).getByTestId("certificate-verify-link").click();
  await expect(learner.getByTestId("verify-name")).toHaveText("Sok Dra");

  // Another learner can't download it: the same answer as for an unknown id.
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await other.goto(`${HOST}/sign-in`);
  await signIn({ page: other, email: otherEmail, password });
  await other.waitForURL((url) => url.pathname !== "/sign-in");
  await expect(rpcAs({ page: other, origin: HOST }).certificate.download({ certificateId })).rejects.toMatchObject({ code: "CERTIFICATE_NOT_FOUND" });
  await expect(rpcAs({ page: other, origin: HOST }).certificate.listMine()).resolves.toEqual({ certificates: [] });

  // The name is locked: on another course's exam page the learner can't change it.
  await finishLessons({ page: learner, lessonIds: second.lessonIds });
  await learner.goto(`${HOST}${examPathOf(second.courseId)}`);
  await expect(learner.getByTestId("exam-certificate-name")).toContainText("Sok Dra");
  await expect(learner.getByTestId("exam-name-locked")).toContainText("The site's admin can fix a typo");
  await expect(learner.getByRole("button", { name: "Change" })).toHaveCount(0);
  const profile = await rpcAs({ page: learner, origin: HOST }).profile.get();
  await expect(rpcAs({ page: learner, origin: HOST }).profile.update({ expectedVersion: profile.version, certificateName: "Sok Dara" })).rejects.toMatchObject({ code: "CERTIFICATE_NAME_LOCKED" });

  // The admin (this course's author is one, exam-helpers) fixes the typo by the id in the learner's verify link.
  const author = await browser.newContext({ storageState: firstAuthorSession });
  const authorPage = await author.newPage();
  await authorPage.goto(`${HOST}/admin/certificates`);
  await authorPage.getByTestId("fix-link").fill(`${HOST}/verify/${certificateId}`);
  await expect(authorPage.getByTestId("fix-current-name")).toHaveText("Sok Dra");
  await authorPage.getByTestId("fix-name").fill("Sok Dara");
  await authorPage.getByTestId("fix-submit").click();
  await expect(authorPage.getByTestId("fix-current-name")).toHaveText("Sok Dara");

  // The verify page shows the fixed name (a new browser: the page may be kept a minute), the PDF is rebuilt from it,
  // and the learner's saved name followed, so their next certificate is right.
  const later = await (await browser.newContext()).newPage();
  await later.goto(`${HOST}/verify/${certificateId}`);
  await expect(later.getByTestId("verify-name")).toHaveText("Sok Dara");
  await learner.reload();
  await expect(learner.getByTestId("exam-certificate-name")).toContainText("Sok Dara");

  expect(withoutHandledConflicts(problems)).toEqual([]);
  await Promise.all([learnerContext.close(), visitorContext.close(), otherContext.close(), author.close()]);
});

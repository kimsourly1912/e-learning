import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { grantAdmin, rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { HOST, signIn } from "./exam-helpers";

// M27's "done when" on the built Worker (decision 0067): a learner applies, the admin approves or rejects, a new author
// makes a draft, one author can't open another's course, and only the admin sees the admin area.
// `pnpm e2e:serve` turns applications on; wrangler.jsonc keeps them off. The e2e database is shared by every spec, so
// each check finds its own request by a name with a suffix.

const PASSWORD = "many authors password";

interface SessionForOptions {
  browser: Browser;
  email: string;
}

async function sessionFor(options: SessionForOptions) {
  const { browser, email } = options;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${HOST}/sign-in`);
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname !== "/sign-in");
  return page;
}

interface ApplyOptions {
  page: Page;
  publicName: string;
}

/** Sends a request from the avatar menu's link. Cloudflare's test widget passes on its own after a moment. */
async function apply(options: ApplyOptions) {
  const { page, publicName } = options;
  await page.goto(`${HOST}/courses`);
  // The page is server-rendered: a press before the app runs is lost, so open the menu again if needed.
  const becomeAuthor = page.getByRole("menuitem", { name: "Become an author" });
  await expect(async () => {
    await page.keyboard.press("Escape");
    await page.getByTestId("account-menu").click({ timeout: 1_000 });
    await becomeAuthor.click({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel("Public name").fill(publicName);
  await page.getByLabel("What will you teach?").fill("SQL for beginners");
  await expect(async () => {
    await page.getByRole("button", { name: "Send request" }).click({ timeout: 1_000 });
    await expect(page.getByTestId("apply-waiting")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

interface OpenRequestOptions {
  admin: Page;
  publicName: string;
}

async function openRequest(options: OpenRequestOptions) {
  const { admin, publicName } = options;
  // The address the email about a new request opens: a redirect to the list.
  await admin.goto(`${HOST}/admin/applications`);
  await admin.waitForURL((url) => url.pathname === "/admin/authors");
  // Waiting requests come first, so a new one is on the first page.
  await admin.getByTestId("application-list").getByRole("link", { name: publicName }).click();
  await expect(admin.getByTestId("request-status")).toBeVisible();
}

test("a learner applies, the admin approves one and rejects another, and the new author makes a draft", async ({ browser }) => {
  test.skip(!process.env.E2E_NETWORK, "needs internet for Turnstile siteverify (CI sets E2E_NETWORK=1)");
  test.setTimeout(180_000);
  const suffix = Date.now().toString(36);
  await seedAuthor({ email: `many-admin-${suffix}@example.com`, password: PASSWORD });
  await seedLearner({ email: `many-yes-${suffix}@example.com`, password: PASSWORD });
  await seedLearner({ email: `many-no-${suffix}@example.com`, password: PASSWORD });
  const admin = await sessionFor({ browser, email: `many-admin-${suffix}@example.com` });
  grantAdmin({ email: `many-admin-${suffix}@example.com` });
  const accepted = await sessionFor({ browser, email: `many-yes-${suffix}@example.com` });
  const refused = await sessionFor({ browser, email: `many-no-${suffix}@example.com` });

  await apply({ page: accepted, publicName: `Yes ${suffix}` });
  await apply({ page: refused, publicName: `No ${suffix}` });

  await test.step("the admin approves, and the new author makes a draft", async () => {
    await openRequest({ admin, publicName: `Yes ${suffix}` });
    await admin.getByTestId("approve").click();
    await admin.getByRole("dialog", { name: "Approve this request?" }).getByRole("button", { name: "Approve" }).click();
    await expect(admin.getByTestId("request-status")).toHaveText("Approved");

    await accepted.goto(`${HOST}/become-an-author`);
    await expect(accepted.getByTestId("apply-author")).toBeVisible();
    await accepted.goto(`${HOST}/author`);
    await accepted.getByRole("button", { name: "New course", exact: true }).click();
    await accepted.getByLabel("New course title").fill(`First course ${suffix}`);
    await accepted.getByRole("button", { name: "Create draft" }).click();
    await accepted.waitForURL(/\/author\/courses\/[^/]+$/);
    await expect(accepted.getByRole("heading", { name: `First course ${suffix}` })).toBeVisible();
  });

  await test.step("the admin rejects, and the applicant sees the reason and the date", async () => {
    await openRequest({ admin, publicName: `No ${suffix}` });
    await admin.getByTestId("reject").click();
    const dialog = admin.getByRole("dialog", { name: "Reject this request?" });
    await dialog.getByLabel("Reason").fill("Please add a sample lesson first.");
    await dialog.getByTestId("reject-confirm").click();
    await expect(admin.getByTestId("request-status")).toHaveText("Rejected");

    await refused.goto(`${HOST}/become-an-author`);
    await expect(refused.getByTestId("apply-reason")).toHaveText("Please add a sample lesson first.");
    await expect(refused.getByTestId("apply-again")).toContainText("You can send a new request from");
  });
});

test("one author can't open another's course, and a learner sees no admin data", async ({ browser }) => {
  const suffix = Date.now().toString(36);
  await seedAuthor({ email: `many-first-${suffix}@example.com`, password: PASSWORD });
  await seedAuthor({ email: `many-second-${suffix}@example.com`, password: PASSWORD });
  await seedLearner({ email: `many-learner-${suffix}@example.com`, password: PASSWORD });

  await test.step("a second author gets not found on the first author's course", async () => {
    const first = await sessionFor({ browser, email: `many-first-${suffix}@example.com` });
    const course = await rpcAs({ page: first, origin: HOST }).course.create({ title: `Private ${suffix}` });
    const second = await sessionFor({ browser, email: `many-second-${suffix}@example.com` });
    await expect(rpcAs({ page: second, origin: HOST }).course.get({ id: course.id })).rejects.toMatchObject({ status: 404 });
    await second.goto(`${HOST}/author/courses/${course.id}`);
    await expect(second.getByText("This course no longer exists.")).toBeVisible();
    await expect(second.getByText(`Private ${suffix}`)).toHaveCount(0);
  });

  await test.step("a learner on the admin pages gets the error page, not the admin area", async () => {
    const learner = await sessionFor({ browser, email: `many-learner-${suffix}@example.com` });
    await expect(rpcAs({ page: learner, origin: HOST }).admin.application.list({ page: 1 })).rejects.toMatchObject({ status: 403 });
    for (const path of ["/admin", "/admin/authors", "/admin/categories"]) {
      await learner.goto(`${HOST}${path}`);
      await expect(learner.getByRole("heading", { name: "Access denied" })).toBeVisible();
      await expect(learner.getByRole("link", { name: "Audit log" })).toHaveCount(0);
    }
  });

  await test.step("a learner who signs in with an admin address left behind goes home", async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${HOST}/admin/reports`);
    await page.waitForURL(/\/sign-in\?returnTo=/);
    await signIn({ page, email: `many-learner-${suffix}@example.com`, password: PASSWORD });
    await page.waitForURL((url) => url.pathname === "/");
    await context.close();
  });
});

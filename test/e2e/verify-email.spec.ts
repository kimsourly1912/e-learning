import { expect, test } from "./fixtures";
import { emailedPasswordLink, queryLocalDb } from "./author-helpers";
import { choosePasswordOnPage, HOST, signUpOnPage } from "./exam-helpers";

// A new account's password is chosen with the emailed link (decision 0092), on the built Worker. The link is read from the
// outbox: no email is really sent.

test("sign up with an email only, open the link, choose a password and be back signed in; the used link offers a new one", async ({ page, browser }) => {
  test.skip(!process.env.E2E_NETWORK, "needs internet for Turnstile siteverify (CI sets E2E_NETWORK=1)");
  const email = `verify-${Date.now().toString(36)}@example.com`;
  const verified = () => queryLocalDb<{ verified: number }>(`select email_verified as verified from user where email = '${email}'`);

  await page.goto(`${HOST}/sign-up?returnTo=/settings`);
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await signUpOnPage({ page, email });
  await expect(page.getByTestId("check-your-email")).toContainText(email);
  expect(new URL(page.url()).pathname).toBe("/sign-up");

  // Opening the link alone, as a mail scanner does, changes nothing.
  const link = emailedPasswordLink(email);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Choose your password" })).toBeVisible();
  expect(verified()).toEqual([{ verified: 0 }]);

  await choosePasswordOnPage({ page, link, password: "e2e password long enough" });
  await page.waitForURL((url) => url.pathname === "/settings");
  await expect(page.getByText(email)).toBeVisible();
  expect(verified()).toEqual([{ verified: 1 }]);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "This link didn't work" })).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Send a new link" })).toBeVisible();
  await visitor.context().close();
});

test("the address of Better Auth's own verification link leads to the page that sends a new one", async ({ page }) => {
  await page.goto(`${HOST}/api/auth/verify-email?token=old&callbackURL=%2Fverify-email%3Fverified%3D1`);
  await expect(page.getByRole("heading", { name: "This link didn't work" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
});

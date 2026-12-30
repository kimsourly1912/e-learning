import { expect, test } from "./fixtures";
import { emailedVerifyLink } from "./author-helpers";
import { HOST, signIn, signUpOnPage } from "./exam-helpers";

// Verify before sign-in (decision 0091) on the built Worker. The link is read from the outbox: no email is really sent.
test.skip(!process.env.E2E_NETWORK, "needs internet for Turnstile siteverify (CI sets E2E_NETWORK=1)");

test("sign up, check your email, can't sign in yet, open the link and be back signed in", async ({ page }) => {
  const email = `verify-${Date.now().toString(36)}@example.com`;
  const password = "e2e password long enough";

  await page.goto(`${HOST}/sign-up?returnTo=/settings`);
  await signUpOnPage({ page, email, password });
  await expect(page.getByTestId("check-your-email")).toContainText(email);
  expect(new URL(page.url()).pathname).toBe("/sign-up");

  await page.goto(`${HOST}/sign-in?returnTo=/settings`);
  await signIn({ page, email, password });
  await expect(page.getByTestId("send-verify-link")).toBeVisible();

  await page.goto(emailedVerifyLink(email));
  await expect(page.getByRole("heading", { name: "Your email is verified" })).toBeVisible();
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/settings");
  await expect(page.getByText(email)).toBeVisible();
});

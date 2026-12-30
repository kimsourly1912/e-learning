import { expect, test } from "./fixtures";
import { seedLearner } from "./author-helpers";
import { HOST, signIn } from "./exam-helpers";

// Route guards (decision 0060): account pages send a visitor to sign in, and the sign-in pages send a signed-in user on.

test("a visitor signs in before an account page, and a signed-in user can't open the sign-in pages", async ({ page }) => {
  const email = `guards-${Date.now().toString(36)}@example.com`;
  const password = "learner password long enough";
  await seedLearner({ email, password });

  // A visitor can ask for a new verification link without an account to sign in with (decision 0091).
  await page.goto(`${HOST}/verify-email?returnTo=/settings`);
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();

  for (const path of ["/my-learning", "/author/api-keys", "/settings"]) {
    await page.goto(`${HOST}${path}`);
    await page.waitForURL((url) => url.pathname === "/sign-in" && Boolean(url.searchParams.get("returnTo")?.startsWith(path)));
  }
  await signIn({ page, email, password });
  await page.waitForURL((url) => url.pathname === "/settings");

  for (const path of ["/sign-in", "/sign-up", "/reset-password", "/verify-email"]) {
    await page.goto(`${HOST}${path}?returnTo=/settings`);
    await page.waitForURL((url) => url.pathname === "/settings");
    await expect(page.getByLabel("Nickname")).toBeVisible();
  }
  // Home is an ad page with its own CSP: the redirect loads it fully.
  await page.goto(`${HOST}/sign-in`);
  await page.waitForURL((url) => url.pathname === "/");

  // Still open: signing in again.
  await page.goto(`${HOST}/sign-in?returnTo=/settings&reauth=1`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

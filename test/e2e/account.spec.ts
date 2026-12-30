import { expect, test } from "./fixtures";
import { signUpVerified } from "./author-helpers";
import { signIn } from "./exam-helpers";

// The M3 flow on the built Worker: sign up with email, sign in, change the nickname in settings.
// Sign-up needs Turnstile: the Worker runs with Cloudflare's test secret, which accepts the published dummy
// token, but it still calls Cloudflare's siteverify, so this needs internet. CI sets E2E_NETWORK=1.
test.skip(!process.env.E2E_NETWORK, "needs internet for Turnstile siteverify (CI sets E2E_NETWORK=1)");

test("sign up, sign in and change the nickname", async ({ page, goto, request, baseURL }) => {
  const suffix = Date.now().toString(36);
  const email = `e2e-${suffix}@example.com`;
  const password = "e2e password long enough";

  await signUpVerified({ request, origin: new URL(baseURL!).origin, email, password, data: { isAdmin: true, authorStatus: "active" } });

  await goto("/sign-in?returnTo=/settings", { waitUntil: "hydration" });
  await signIn({ page, email, password });
  await page.waitForURL("**/settings");

  const nickname = page.getByLabel("Nickname");
  await expect(nickname).toHaveValue(/^Learner\d{4,8}$/);
  await expect(page.getByText(email)).toBeVisible();

  const chosen = `E2e_${suffix}`.slice(0, 20);
  await nickname.fill(chosen);
  await page.getByAltText("fox").click();
  await expect(page.getByRole("radio", { name: "fox" })).toBeChecked();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Nickname")).toHaveValue(chosen);
  // The 30-day wait has started.
  await expect(page.getByLabel("Nickname")).toBeDisabled();

  // The roles in the sign-up body were dropped: every procedure sees a learner.
  const profile = await page.evaluate(async () => (await fetch("/api/auth/get-session")).json());
  expect(profile.user.isAdmin).toBe(false);
  expect(profile.user.authorStatus).toBe("none");
});

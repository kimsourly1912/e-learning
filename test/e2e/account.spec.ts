import { expect, test } from "./fixtures";

// The M3 flow on the built Worker: sign up with email, sign in, change the nickname in settings.
// Sign-up needs Turnstile: the Worker runs with Cloudflare's test secret, which accepts the published dummy
// token, but it still calls Cloudflare's siteverify, so this needs internet. CI sets E2E_NETWORK=1.
test.skip(!process.env.E2E_NETWORK, "needs internet for Turnstile siteverify (CI sets E2E_NETWORK=1)");

const DUMMY_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

test("sign up, sign in and change the nickname", async ({ page, goto, request, baseURL }) => {
  const suffix = Date.now().toString(36);
  const email = `e2e-${suffix}@example.com`;
  const password = "e2e password long enough";

  const signUp = await request.post("/api/auth/sign-up/email", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json", "x-captcha-response": DUMMY_TURNSTILE_TOKEN },
    data: { email, password, name: "Learner", isAdmin: true, authorStatus: "active" },
  });
  expect(signUp.status()).toBe(200);

  await goto("/sign-in?returnTo=/settings", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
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

  // Settings has no Turnstile (its strict CSP keeps moving to it client-side): resending happens on /verify-email.
  await page.getByRole("link", { name: "Send the link again" }).click();
  await page.waitForURL("**/verify-email?returnTo=/settings");
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  // Cloudflare's test widget passes on its own after a moment.
  await expect(async () => {
    await page.getByRole("button", { name: /Send a new link|Email sent/ }).click({ timeout: 1_000 });
    await expect(page.getByRole("button", { name: "Email sent" })).toBeDisabled({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });

  // The roles in the sign-up body were dropped: every procedure sees a learner.
  const profile = await page.evaluate(async () => (await fetch("/api/auth/get-session")).json());
  expect(profile.user.isAdmin).toBe(false);
  expect(profile.user.authorStatus).toBe("none");
});

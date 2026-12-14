import { expect, test } from "./fixtures";

test.skip(!process.env.E2E_NETWORK, "debug");
test("debug sign up then save", async ({ page, goto, request, baseURL }) => {
  const suffix = Date.now().toString(36);
  const email = `dbg-${suffix}@example.com`;
  const password = "e2e password long enough";
  const signUp = await request.post("/api/auth/sign-up/email", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json", "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" },
    data: { email, password, name: "Learner", isAuthor: true },
  });
  expect(signUp.status()).toBe(200);
  const seen: string[] = [];
  page.on("response", (r) => { if (!/\.(js|css|svg|png|woff2?|ico)(\?|$)/.test(r.url()) && !r.url().includes("/_nuxt/")) seen.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  page.on("console", (m) => seen.push(`console.${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}`));
  await goto("/sign-in?returnTo=/settings", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/settings");
  const nickname = page.getByLabel("Nickname");
  await expect(nickname).toHaveValue(/^Learner\d{4,8}$/);
  const chosen = `E2e_${suffix}`.slice(0, 20);
  await nickname.fill(chosen);
  await page.getByAltText("fox").click();
  const before = await page.locator("body").innerText();
  seen.push("BEFORE-SAVE disabled? " + (await page.getByRole("button", { name: "Save" }).isDisabled()) + " nicknameval=" + (await nickname.inputValue()) + " checked fox=" + (await page.getByRole("radio", { name: "fox" }).isChecked()));
  await page.getByRole("button", { name: "Save" }).click();
  seen.push("AFTER-CLICK");
  void before;
  await page.waitForTimeout(1500);
  seen.push("SAVED-COUNT@1.5s " + (await page.getByText("Saved", { exact: true }).count()));
  await page.waitForTimeout(2500);
  const text = await page.locator("body").innerText();
  throw new Error(`DEBUG chosen=${chosen}\n--- seen:\n${seen.join("\n")}\n--- body:\n${text.slice(0, 1500)}`);
});

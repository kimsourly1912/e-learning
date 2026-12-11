import { expect, test } from "@playwright/test";

// One smoke test of the built Worker: the page renders with its strict CSP and no errors,
// every response carries the security headers, the API answers, and writes from other sites fail.

test("home page renders with a strict CSP and no browser errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);

  const headers = response!.headers();
  expect(headers["content-security-policy"]).toContain("script-src 'self' 'sha256-");
  expect(headers["content-security-policy"]).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);

  // Hydration ran: Nuxt's client app mounted (it needs the hashed inline config script).
  await expect(page.locator("#__nuxt")).not.toBeEmpty();
  await page.waitForFunction(() => Boolean((window as { useNuxtApp?: unknown }).useNuxtApp) || document.querySelector("[data-v-app]") !== null);
  expect(problems).toEqual([]);
});

test("health.check answers through the API", async ({ request, baseURL }) => {
  const response = await request.post("/rpc/health/check", {
    headers: { origin: baseURL!, "content-type": "application/json" },
    data: { json: null },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ json: { ok: true } });
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
});

test("a write from another site is refused", async ({ request }) => {
  const response = await request.post("/rpc/health/check", {
    headers: { origin: "https://evil.example", "content-type": "application/json" },
    data: { json: null },
  });
  expect(response.status()).toBe(403);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
});

test("a write with no origin is refused", async ({ request }) => {
  const response = await request.post("/rpc/health/check", { data: { json: null } });
  expect(response.status()).toBe(403);
});

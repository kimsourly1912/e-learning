import { expect, test } from "./fixtures";
import { blockGoogleAds, withoutBlockedRequests } from "./ads-helpers";
import { collectProblems } from "./exam-helpers";

// Smoke tests of the built Worker: pages render with their strict CSP and no errors, every response
// carries the security headers, the API answers, and every error made before oRPC runs has the one
// error format (code plus request id).

test("home page renders with the ad page nonce CSP and no browser errors", async ({ page, goto }) => {
  const problems = collectProblems(page);
  await blockGoogleAds(page);
  // e2e:serve sets a test AdSense publisher id, so home gets the ad page CSP (decision 0037). Hydration needs Nuxt's
  // config script and entry module to run by their nonce, and the chunks they import to run through 'strict-dynamic'.
  const response = await goto("/", { waitUntil: "hydration" });
  expect(response?.status()).toBe(200);

  const headers = response!.headers();
  const nonce = /script-src 'nonce-([A-Za-z0-9+/=]+)' 'strict-dynamic'/.exec(headers["content-security-policy"] ?? "")?.[1];
  expect(nonce).toBeDefined();
  expect(headers["content-security-policy"]).not.toMatch(/script-src[^;]*'self'/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);

  // Every script tag carries this response's nonce, and the next response gets a new one.
  const scripts = await page.locator("script").evaluateAll((elements) => elements.map((element) => (element as HTMLScriptElement).nonce));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every((value) => value === nonce)).toBe(true);
  const again = await page.request.get("/");
  expect(again.headers()["content-security-policy"]).not.toContain(`'nonce-${nonce}'`);

  await expect(page.locator("#__nuxt")).not.toBeEmpty();
  expect(withoutBlockedRequests(problems)).toEqual([]);
});

test("only home, the catalog and course pages get the ad page CSP; lesson and personal pages keep the strict CSP", async ({
  request,
}) => {
  // A missing course renders Nuxt's error page, which keeps the strict CSP (no ads there); a real course page is checked
  // with the ad script e2e.
  for (const path of ["/", "/courses", "/courses?category=none"]) {
    expect((await request.get(path)).headers()["content-security-policy"], path).toContain("'strict-dynamic'");
  }
  for (const path of ["/learn/no-such-course/x", "/learn/no-such-course/exam", "/courses/no-such-course/x", "/verify/abcdefghijklmnopqrstuv", "/sign-in", "/my-learning", "/leaderboard"]) {
    const csp = (await request.get(path)).headers()["content-security-policy"] ?? "";
    expect(csp, path).toContain("script-src 'self' ");
    expect(csp, path).not.toContain("nonce-");
    expect(csp, path).not.toContain("unsafe-eval");
  }
});

test("moving between an ad page and any other page loads a new document with that page's own CSP", async ({ page, goto }) => {
  // A browser keeps the CSP of the document it loaded, so a client-side move would carry the ad page CSP (and any ad
  // script) into a page without ads. app/plugins/ad-boundary.client.ts makes these moves full page loads (decision 0037).
  function documentResponse(pathname: string) {
    return page.waitForResponse(
      (response) => response.request().resourceType() === "document" && new URL(response.url()).pathname === pathname,
    );
  }

  await goto("/", { waitUntil: "hydration" });
  const leaderboard = documentResponse("/leaderboard");
  await page.locator("header").getByRole("link", { name: "Leaderboard", exact: true }).click();
  const leaderboardCsp = (await leaderboard).headers()["content-security-policy"] ?? "";
  expect(leaderboardCsp).toContain("script-src 'self' ");
  expect(leaderboardCsp).not.toContain("nonce-");

  // The leaderboard has no header links, so the move back is a router push, as a link would make.
  await goto("/leaderboard", { waitUntil: "hydration" });
  const catalog = documentResponse("/courses");
  await page.evaluate(() => {
    const app = (window as unknown as { useNuxtApp: () => { $router: { push: (path: string) => Promise<unknown> } } }).useNuxtApp();
    void app.$router.push("/courses");
  });
  expect((await catalog).headers()["content-security-policy"]).toContain("'strict-dynamic'");
});

test("staging asks search engines to skip every response, and /ads.txt names the publisher", async ({ request }) => {
  for (const path of ["/", "/courses", "/sign-in", "/rpc/health/check", "/no-such-page"]) {
    expect((await request.get(path)).headers()["x-robots-tag"], path).toBe("noindex");
  }
  const adsTxt = await request.get("/ads.txt");
  expect(adsTxt.status()).toBe(200);
  expect(await adsTxt.text()).toBe("google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0\n");
});

test("the sign-in page (SPA) renders with a strict CSP and no browser errors", async ({ page, goto }) => {
  const problems = collectProblems(page);
  const response = await goto("/sign-in?returnTo=//evil.example", { waitUntil: "hydration" });
  expect(response?.headers()["content-security-policy"]).toContain("frame-src https://challenges.cloudflare.com;");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  // The return path to another site was dropped: the sign-up link carries "/" instead.
  await expect(page.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/sign-up?returnTo=%2F");
  expect(problems).toEqual([]);
});

test("the reset page has a way back to sign in", async ({ page, goto }) => {
  await goto("/reset-password", { waitUntil: "hydration" });
  await page.getByTestId("back-to-sign-in").click();
  await page.waitForURL("**/sign-in");
});

test("only the Turnstile pages allow Cloudflare's challenge script", async ({ request }) => {
  for (const path of ["/sign-in", "/sign-up", "/reset-password", "/verify-email", "/become-an-author"]) {
    const csp = (await request.get(path)).headers()["content-security-policy"];
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
  }
  for (const path of ["/", "/my-learning", "/settings"]) {
    expect((await request.get(path)).headers()["content-security-policy"]).not.toContain("challenges.cloudflare.com");
  }
});

test("resending the verification email without a Turnstile token is refused", async ({ request, baseURL }) => {
  const response = await request.post("/api/auth/send-verification-email", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json", "cf-connecting-ip": "203.0.113.30" },
    data: { email: "someone@example.com" },
  });
  expect(response.status()).toBe(400);
});

test("health.check answers through the API", async ({ request, baseURL }) => {
  const response = await request.post("/rpc/health/check", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" },
    data: { json: null },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ json: { ok: true } });
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
});

test("an API body over the size limit is refused before it is read", async ({ request, baseURL }) => {
  // oRPC reads the whole body before the policy check, so the route caps it first (server/utils/request-body.ts).
  const response = await request.post("/rpc/health/check", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" },
    data: JSON.stringify({ json: "x".repeat(3 * 1024 * 1024) }),
  });
  expect(response.status()).toBe(413);
  expect(await response.json()).toMatchObject({ json: { code: "PAYLOAD_TOO_LARGE", data: { requestId: expect.any(String) } } });
});

test("an upload from a visitor is refused before its body is read", async ({ request, baseURL }) => {
  const response = await request.post("/rpc/lesson/uploadImage", {
    headers: { origin: new URL(baseURL!).origin },
    multipart: { data: JSON.stringify({ json: { id: crypto.randomUUID(), file: {} } }), "0": { name: "a.png", mimeType: "image/png", buffer: Buffer.alloc(16) } },
  });
  expect(response.status()).toBe(401);
  expect(await response.json()).toMatchObject({ json: { code: "UNAUTHENTICATED" } });
});

test("a write from another site is refused in the API error format", async ({ request }) => {
  const response = await request.post("/rpc/health/check", {
    headers: { origin: "https://evil.example", "content-type": "application/json" },
    data: { json: null },
  });
  expect(response.status()).toBe(403);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  const body = await response.json();
  expect(body).toMatchObject({ json: { code: "FORBIDDEN", status: 403, data: { requestId: response.headers()["x-request-id"] } } });
});

test("a write with no origin is refused", async ({ request }) => {
  const response = await request.post("/rpc/health/check", { data: { json: null } });
  expect(response.status()).toBe(403);
});

test("an unknown procedure is 404 in the API error format", async ({ request, baseURL }) => {
  const response = await request.post("/rpc/nope/missing", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" },
    data: { json: null },
  });
  expect(response.status()).toBe(404);
  expect(await response.json()).toMatchObject({ json: { code: "NOT_FOUND", data: { requestId: expect.any(String) } } });
});

test("a visitor calling profile.get is told to sign in (Better Auth reads the session on D1)", async ({ request, baseURL }) => {
  const response = await request.post("/rpc/profile/get", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" },
    data: { json: null },
  });
  expect(response.status()).toBe(401);
  expect(await response.json()).toMatchObject({ json: { code: "UNAUTHENTICATED", data: { requestId: expect.any(String) } } });
});

test("a visitor calling account.delete or stats.overview is told to sign in", async ({ request, baseURL }) => {
  for (const procedure of ["account/delete", "stats/overview"]) {
    const response = await request.post(`/rpc/${procedure}`, {
      headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" },
      data: { json: null },
    });
    expect(response.status(), procedure).toBe(401);
    expect(await response.json()).toMatchObject({ json: { code: "UNAUTHENTICATED", data: { requestId: expect.any(String) } } });
  }
});

test("sign-up without a Turnstile token is refused", async ({ request, baseURL }) => {
  const response = await request.post("/api/auth/sign-up/email", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
    data: { email: "bot@example.com", password: "long enough password", name: "Bot" },
  });
  expect(response.status()).toBe(400);
});

test("password sign-in without a Turnstile token is refused", async ({ request, baseURL }) => {
  const response = await request.post("/api/auth/sign-in/email", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json" },
    data: { email: "nobody@example.com", password: "wrong password" },
  });
  expect(response.status()).toBe(400);
});

test("a request body over its address's limit, or with no length, is refused in the API error format", async ({ request, baseURL }) => {
  const headers = { origin: new URL(baseURL!).origin, "content-type": "application/json" };
  const large = await request.post("/api/auth/sign-in/email", { headers, data: Buffer.alloc(16 * 1024 + 1, 97) });
  expect(large.status()).toBe(413);
  expect(large.headers()["x-content-type-options"]).toBe("nosniff");
  expect(await large.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE", data: { requestId: large.headers()["x-request-id"] } });

  // Node's fetch sends a stream in chunks, without Content-Length.
  const chunked = await fetch(new URL("/api/auth/sign-in/email", baseURL), {
    method: "POST",
    headers,
    body: new Blob(["{}"]).stream(),
    duplex: "half",
  } as RequestInit);
  expect(chunked.status).toBe(411);
  expect(await chunked.json()).toMatchObject({ code: "LENGTH_REQUIRED" });
});

test("password sign-in is rate limited per client IP in the API error format", async ({ request, baseURL }) => {
  const attempt = () => request.post("/api/auth/sign-in/email", {
    headers: { origin: new URL(baseURL!).origin, "content-type": "application/json", "cf-connecting-ip": "203.0.113.20" },
    data: { email: "nobody@example.com", password: "wrong password" },
  });
  let limited;
  for (let i = 0; i < 40 && !limited; i += 1) {
    const response = await attempt();
    if (response.status() === 429) limited = response;
    // Counted before the Turnstile check, which refuses these for having no token.
    else expect(response.status()).toBe(400);
  }
  expect(limited, "no 429 within 40 tries (limit is 20 per minute)").toBeDefined();
  expect(limited!.headers()["retry-after"]).toBe("60");
  expect(await limited!.json()).toMatchObject({ code: "RATE_LIMITED", data: { requestId: expect.any(String) } });
});

test("the author area (SPA) renders with a strict CSP and asks a visitor to sign in", async ({ page, goto }) => {
  const problems = collectProblems(page);
  const response = await goto("/author", { waitUntil: "hydration" });
  expect(response?.headers()["content-security-policy"]).toContain("frame-src 'none'");
  // The API refuses the visitor (401), and the page sends them to sign in, then back here.
  await expect(page).toHaveURL(/\/sign-in\?returnTo=(%2F|\/)author$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(problems.filter((problem) => !problem.includes("401"))).toEqual([]);
});

test("the author stats page (SPA) renders with a strict CSP and asks a visitor to sign in", async ({ page, goto }) => {
  const problems = collectProblems(page);
  const response = await goto("/author/stats", { waitUntil: "hydration" });
  expect(response?.headers()["content-security-policy"]).toContain("frame-src 'none'");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=(%2F|\/)author(%2F|\/)stats$/);
  expect(problems.filter((problem) => !problem.includes("401"))).toEqual([]);
});

test("uploaded course files are served only to the author", async ({ request }) => {
  const response = await request.get("/files/covers/0190a000-0000-7000-8000-000000000001/0190a000-0000-7000-8000-000000000002.png");
  expect(response.status()).toBe(401);
  expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED", data: { requestId: expect.any(String) } });
  expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
});

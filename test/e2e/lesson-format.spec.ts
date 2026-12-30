import { seedAuthor } from "./author-helpers";
import { expect, HOST, test } from "./fixtures";

// The public lesson format check (M18, decision 0052) on the built Worker: its middleware (the Origin exemption and
// RATE_LIMIT_FORMAT) and route, which unit tests can't reach, and the public /lesson-format page that lists the format
// and calls the check.

const CHECK = "/api/lesson-format/v1/check";
const VALID = "---\nformat: lesson/v1\ntitle: SELECT basics\n---\n\n## Rows\n\n::tip\nRead the table first.\n::\n";
const BROKEN = "---\nformat: lesson/v1\ntitle: A\nauthor: Sam\n---\n\n![A table](images/table.png)\n";

test("anyone can check a file with no Origin and no cookie, as JSON or as text/markdown", async ({ playwright }) => {
  const bare = await playwright.request.newContext({ baseURL: HOST, extraHTTPHeaders: { "cf-connecting-ip": "203.0.113.40" } });
  try {
    const asText = await bare.post(CHECK, { headers: { "content-type": "text/markdown" }, data: VALID });
    expect(asText.status()).toBe(200);
    expect(asText.headers()["cache-control"]).toBe("no-store");
    expect(asText.headers()["access-control-allow-origin"]).toBeUndefined();
    expect(await asText.json()).toEqual({
      ok: true,
      format: "lesson/v1",
      lesson: { format: "lesson/v1", title: "SELECT basics" },
      problems: [],
    });

    const asJson = await bare.post(CHECK, { data: { file: BROKEN } });
    expect(asJson.status()).toBe(200);
    expect(await asJson.json()).toMatchObject({
      ok: false,
      lesson: null,
      problems: [
        { code: "FIELD_NOT_ALLOWED", element: "front-matter", detail: "author", line: 4 },
        { code: "IMAGE_NOT_UPLOADED", element: "img", detail: "images/table.png" },
      ],
    });

    // The exemption is this exact path only: another write with no Origin is still refused.
    const elsewhere = await bare.post("/rpc/health/check", { data: { json: null } });
    expect(elsewhere.status()).toBe(403);
  } finally {
    await bare.dispose();
  }
});

test("the answer is the same with an author's session cookie", async ({ request, playwright, baseURL }) => {
  const email = `format-author-${Date.now()}@example.com`;
  await seedAuthor({ email, password: "author password 1" });
  const origin = new URL(baseURL!).origin;
  const signIn = await request.post("/api/auth/sign-in/email", {
    // Cloudflare's published dummy token, which its test secret accepts.
    headers: { origin, "content-type": "application/json", "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" },
    data: { email, password: "author password 1" },
  });
  expect(signIn.status()).toBe(200);
  const withCookie = await request.post(CHECK, { headers: { "content-type": "text/markdown" }, data: BROKEN });
  const bare = await playwright.request.newContext({ baseURL: HOST, extraHTTPHeaders: { "cf-connecting-ip": "203.0.113.41" } });
  try {
    const without = await bare.post(CHECK, { headers: { "content-type": "text/markdown" }, data: BROKEN });
    expect(await withCookie.json()).toEqual(await without.json());
  } finally {
    await bare.dispose();
  }
});

test("refuses a request over 256 KB and one it can't read", async ({ request }) => {
  const large = await request.post(CHECK, { headers: { "content-type": "text/markdown" }, data: "a".repeat(256 * 1024 + 1) });
  expect(large.status()).toBe(413);
  expect(await large.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE", data: { requestId: expect.any(String) } });

  const tooLong = await request.post(CHECK, { headers: { "content-type": "text/markdown" }, data: `${VALID}${"a".repeat(100_001)}` });
  expect(tooLong.status()).toBe(400);
  expect(await tooLong.json()).toMatchObject({ code: "DOCUMENT_TOO_LARGE" });

  const wrongType = await request.post(CHECK, { headers: { "content-type": "application/x-www-form-urlencoded" }, data: "file=x" });
  expect(wrongType.status()).toBe(415);
});

test("is rate limited to 20 checks a minute per client IP", async ({ request }) => {
  const attempt = () => request.post(CHECK, {
    headers: { "content-type": "text/markdown", "cf-connecting-ip": "203.0.113.42" },
    data: VALID,
  });
  let limited;
  let allowed = 0;
  for (let i = 0; i < 40 && !limited; i += 1) {
    const response = await attempt();
    if (response.status() === 429) limited = response;
    else {
      expect(response.status()).toBe(200);
      allowed += 1;
    }
  }
  expect(limited, "no 429 within 40 checks (limit is 20 per minute)").toBeDefined();
  expect(allowed).toBeGreaterThanOrEqual(20);
  expect(limited!.headers()["retry-after"]).toBe("60");
  expect(await limited!.json()).toMatchObject({ code: "RATE_LIMITED" });
});

test("serves the format files to anyone", async ({ request }) => {
  const manifest = await request.get("/lesson-format/v1.json");
  expect(manifest.status()).toBe(200);
  expect(await manifest.json()).toMatchObject({ format: "lesson/v1", blocks: expect.any(Array), problems: expect.any(Array) });
  for (const path of ["/lesson-format/front-matter.schema.json", "/lesson-format/example.md", "/lesson-format/SKILL.md", "/llms.txt"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).toContain("lesson/v1");
  }
});

test("/lesson-format lists every block of the manifest and the check box shows the problems of a bad file", async ({ page, request, goto }) => {
  const manifest = (await (await request.get("/lesson-format/v1.json")).json()) as { blocks: { id: string }[]; problems: { code: string; fix: string }[] };
  expect(manifest.blocks.length).toBeGreaterThan(20);

  await goto("/lesson-format", { waitUntil: "hydration" });
  await expect(page.getByRole("heading", { level: 1, name: "Lesson file format" })).toBeVisible();
  await expect(page).toHaveTitle(/Lesson file format/);
  for (const block of manifest.blocks) await expect(page.getByTestId(`format-block-${block.id}`), block.id).toBeAttached();
  for (const problem of manifest.problems) await expect(page.getByTestId(`format-problem-${problem.code}`), problem.code).toContainText(problem.fix);
  for (const path of ["/lesson-format/v1.json", "/lesson-format/front-matter.schema.json", "/lesson-format/example.md", "/lesson-format/SKILL.md", "/llms.txt"]) {
    await expect(page.locator(`a[href="${path}"]`).first(), path).toBeVisible();
  }
  // No ad script and no signed-in call: a plain public page.
  await expect(page.locator('script[src*="adsbygoogle"]')).toHaveCount(0);

  const result = page.getByTestId("format-check-result");
  await expect(result).toHaveAttribute("aria-live", "polite");
  await page.getByTestId("format-check-input").fill(BROKEN);
  await page.getByTestId("format-check-submit").click();
  const problems = page.getByTestId("format-check-problem");
  await expect(problems).toHaveCount(2);
  await expect(problems.first()).toContainText("FIELD_NOT_ALLOWED");
  await expect(problems.first()).toContainText("line 4");
  await expect(problems.nth(1)).toContainText("IMAGE_NOT_UPLOADED");

  // A good file passes, and an empty box is refused by the form before any call.
  await page.getByTestId("format-check-input").fill(VALID);
  await page.getByTestId("format-check-submit").click();
  await expect(result).toContainText("No problems");
  await page.getByTestId("format-check-input").fill("");
  await page.getByTestId("format-check-submit").click();
  await expect(page.getByText("Paste a lesson file first")).toBeVisible();
});

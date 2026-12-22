import type { APIRequestContext, Page } from "@playwright/test";
import { expect, HOST, test } from "./fixtures";
import { rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { signIn } from "./exam-helpers";

// M26's "done when" on the built Worker (decision 0066): an AI asks for a code over HTTP, an author allows it on
// /approve, and the AI collects a token and uploads a course that opens as a draft. A denied code answers
// access_denied, a learner can't allow, and a visitor comes back to the same code after signing in. The server's own
// rules are in the part A tests.

const PASSWORD = "author password long enough";

type Goto = (url: string, options: { waitUntil: "hydration" }) => Promise<unknown>;

interface Code {
  deviceCode: string;
  userCode: string;
}

/** What an AI does first. `request` sends this test's own client IP (fixtures.ts), so its limits are its own. */
async function askForCode(request: APIRequestContext) {
  const response = await request.post("/api/v1/device/code");
  expect(response.status()).toBe(200);
  return (await response.json()) as Code;
}

const poll = (options: { request: APIRequestContext; code: Code }) =>
  options.request.post("/api/v1/device/token", { data: { deviceCode: options.code.deviceCode } });

interface SignInToApproveOptions {
  page: Page;
  goto: Goto;
  email: string;
  code: Code;
}

async function signInToApprove(options: SignInToApproveOptions) {
  const { page, goto, email, code } = options;
  await goto(`/sign-in?returnTo=${encodeURIComponent(`/approve?code=${code.userCode}`)}`, { waitUntil: "hydration" });
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname === "/approve");
}

const courseJson = (title: string) => ({
  course: {
    format: "course/v1",
    title,
    summary: "A course an AI sent.",
    description: "Saved as a draft after its author pressed Allow.",
    sections: [{ title: "Start", lessons: [{ type: "video", title: "Watch this", video: "https://youtu.be/dQw4w9WgXcQ", minutes: 3 }] }],
  },
});

test("an AI's code is allowed as a new draft, and the uploaded course opens in the author area", async ({ page, request, goto }) => {
  test.setTimeout(90_000);
  const suffix = Date.now().toString(36);
  const email = `device-author-${suffix}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  const code = await askForCode(request);

  await signInToApprove({ page, goto, email, code });
  await expect(page.getByTestId("approve-code")).toHaveText(code.userCode);
  await page.getByTestId("approve-allow").click();
  await expect(page.getByTestId("approve-allowed")).toContainText("Allowed. Go back to your AI.");
  // The used code leaves the address.
  await page.waitForURL((url) => url.pathname === "/approve" && url.search === "");

  // The first poll, so it can't be too soon (slow_down); an allowed code is collected once.
  const collected = await poll({ request, code });
  expect(collected.status()).toBe(200);
  const { uploadToken } = (await collected.json()) as { uploadToken: string };

  const title = `Sent by an AI ${suffix}`;
  const uploaded = await request.post("/api/v1/courses/upload", { headers: { authorization: `Bearer ${uploadToken}` }, data: courseJson(title) });
  expect(uploaded.status()).toBe(201);
  const { courseId, editUrl } = (await uploaded.json()) as { courseId: string; editUrl: string };

  await goto(editUrl, { waitUntil: "hydration" });
  await expect(page.getByRole("heading", { name: title }).first()).toBeVisible();
  expect(await rpcAs({ page, origin: HOST }).course.get({ id: courseId })).toMatchObject({ title, status: "draft" });
});

test("a denied code answers access_denied to the next poll", async ({ page, request, goto }) => {
  const email = `device-deny-${Date.now().toString(36)}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  const code = await askForCode(request);

  await signInToApprove({ page, goto, email, code });
  await page.getByTestId("approve-deny").click();
  await expect(page.getByTestId("approve-denied")).toContainText("Denied. Nothing will be saved.");

  const answer = await poll({ request, code });
  expect(answer.status()).toBe(400);
  expect(await answer.json()).toMatchObject({ error: "access_denied" });
});

test("a learner is told they need an author account and has no Allow button", async ({ page, request, goto }) => {
  const email = `device-learner-${Date.now().toString(36)}@example.com`;
  await seedLearner({ email, password: PASSWORD });
  const code = await askForCode(request);

  await signInToApprove({ page, goto, email, code });
  await expect(page.getByTestId("approve-not-author")).toContainText("You need an author account");
  await expect(page.getByTestId("approve-allow")).toHaveCount(0);
});

test("a visitor signs in and comes back to the same code", async ({ page, request }) => {
  const email = `device-visitor-${Date.now().toString(36)}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  const code = await askForCode(request);

  await page.goto(`${HOST}/approve?code=${code.userCode}`);
  await page.waitForURL((url) => url.pathname === "/sign-in" && url.searchParams.get("returnTo") === `/approve?code=${code.userCode}`);
  await signIn({ page, email, password: PASSWORD });
  await expect(page.getByTestId("approve-code")).toHaveText(code.userCode);
});

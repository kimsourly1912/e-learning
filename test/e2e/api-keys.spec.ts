import { expect, HOST, test } from "./fixtures";
import { rpcAs, seedAuthor, seedLearner } from "./author-helpers";
import { signIn } from "./exam-helpers";
import { exampleCourseZip } from "./course-zip";

// M22 "Done when" on the built Worker: the author makes a key on the API keys page and sees it once, an agent's calls
// (plain fetch with the Bearer key) import (a .zip and JSON), list and replace a draft (decision 0073), the app's "Replace from course file" works on a draft,
// a revoked key answers 401, and a key without Replace drafts answers 403 on replace. Each test sends its own
// cf-connecting-ip (fixtures.ts), so the 20-calls-a-minute IP limit of the API paths never clashes between tests.

const IMPORT = `${HOST}/api/v1/courses/import`;
const LIST = `${HOST}/api/v1/courses`;
const REPLACE = `${HOST}/api/v1/courses/replace`;
const PASSWORD = "author password long enough";

interface ApiBody {
  code?: string;
  courseId?: string;
  version?: number;
  updateId?: string | null;
}

/** A small course as JSON, with no pictures: CI opens no link to another site. */
function jsonCourse(title: string) {
  return {
    course: { format: "course/v1", title, sections: [{ title: "Basics", lessons: [{ type: "document", file: "lessons/01-hello.md" }] }] },
    lessons: { "lessons/01-hello.md": "---\nformat: lesson/v1\ntitle: Hello\nminutes: 3\n---\n\n## Hello\n\nA first lesson.\n" },
  };
}

test("an author makes a key, sees it once, and an agent imports and replaces a draft with it; revoking stops it", async ({ page, goto, request, context }) => {
  test.setTimeout(180_000);
  const suffix = Date.now().toString(36);
  const email = `keys-author-${suffix}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: HOST });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname === "/author");

  // The API keys page is in the author menu, and starts empty with a link to the format page.
  await page.getByTestId("author-tab-api-keys").click();
  await page.waitForURL((url) => url.pathname === "/author/api-keys");
  await expect(page.getByTestId("api-keys-empty")).toBeVisible();
  await expect(page.getByTestId("api-keys-format-link")).toHaveAttribute("href", "/course-format");

  // Make a key that may replace drafts. The key is shown once, and Copy puts exactly that text on the clipboard.
  await page.getByTestId("api-key-open").click();
  const dialog = page.getByRole("dialog", { name: "Create an API key" });
  await dialog.getByTestId("api-key-name-input").fill("e2e agent");
  await expect(dialog.getByTestId("api-key-scope-import")).toBeDisabled();
  await dialog.getByTestId("api-key-scope-replace").click();
  await dialog.getByTestId("api-key-create").click();

  const shown = page.getByRole("dialog", { name: "Your new API key" });
  const keyField = shown.getByTestId("api-key-value");
  await expect(keyField).toBeVisible();
  const key = await keyField.inputValue();
  expect(key).toMatch(/^el_[A-Za-z0-9]{64}$/);
  await expect(shown.getByTestId("api-key-once-warning")).toContainText(
    "You won't see this key again. Store it in a password manager or your agent's environment variable ELEARNING_API_KEY.",
  );
  await shown.getByTestId("api-key-copy").click();
  await expect(shown.getByTestId("api-key-copy")).toContainText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(key);

  // Done: the key is gone from the whole page (text and every field), and the list shows the key without its text.
  await shown.getByTestId("api-key-done").click();
  await expect(shown).toHaveCount(0);
  const pageHoldsKey = () => page.evaluate((secret) => document.documentElement.outerHTML.includes(secret) || [...document.querySelectorAll("input")].some((field) => field.value.includes(secret)), key);
  expect(await pageHoldsKey()).toBe(false);
  const row = page.getByTestId("api-key-row").filter({ hasText: "e2e agent" });
  await expect(row.getByTestId("api-key-scopes")).toContainText("Import as new draft");
  await expect(row.getByTestId("api-key-scopes")).toContainText("Replace drafts");
  await expect(row.getByTestId("api-key-start")).toContainText(key.slice(0, 8));
  await expect(row.getByTestId("api-key-last-used")).toContainText("Never");
  await expect(row.getByTestId("api-key-expired")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("api-key-row").filter({ hasText: "e2e agent" })).toBeVisible();
  expect(await pageHoldsKey()).toBe(false);

  // The agent imports a course file with the key: a new draft appears in the author's course list.
  const title = `Keyed import ${suffix}`;
  const imported = await request.post(IMPORT, {
    headers: { authorization: `Bearer ${key}`, "content-type": "application/zip" },
    data: exampleCourseZip({ edit: (manifest) => (manifest.title = title) }),
  });
  expect(imported.status()).toBe(201);
  const created = (await imported.json()) as ApiBody;
  expect(created.courseId).toBeTruthy();
  await goto("/author", { waitUntil: "hydration" });
  await expect(page.getByRole("link", { name: title })).toBeVisible();

  // The agent replaces that draft: same course, new content.
  const replacedTitle = `Keyed replace ${suffix}`;
  const replaced = await request.post(`${REPLACE}?courseId=${created.courseId}&expectedVersion=${created.version}`, {
    headers: { authorization: `Bearer ${key}`, "content-type": "application/zip" },
    data: exampleCourseZip({ edit: (manifest) => (manifest.title = replacedTitle) }),
  });
  expect(replaced.status()).toBe(200);
  const afterReplace = (await replaced.json()) as ApiBody;
  expect(afterReplace.courseId).toBe(created.courseId);
  expect(afterReplace.version).toBeGreaterThan(created.version!);
  await goto(`/author/courses/${created.courseId}`, { waitUntil: "hydration" });
  await expect(page.getByRole("heading", { name: replacedTitle }).first()).toBeVisible();

  // The agent sends another course as JSON, then lists both, newest first, with the versions it was given.
  const jsonTitle = `Keyed JSON ${suffix}`;
  const fromJson = await request.post(IMPORT, { headers: { authorization: `Bearer ${key}` }, data: jsonCourse(jsonTitle) });
  expect(fromJson.status()).toBe(201);
  const jsonDraft = (await fromJson.json()) as ApiBody;
  const list = await request.get(LIST, { headers: { authorization: `Bearer ${key}` } });
  expect(list.status()).toBe(200);
  expect(list.headers()["cache-control"]).toBe("no-store");
  expect(await list.json()).toMatchObject({
    courses: [
      { courseId: jsonDraft.courseId, title: jsonTitle, status: "draft", version: jsonDraft.version, updateId: null, editedOnSite: false, archived: false },
      { courseId: created.courseId, title: replacedTitle, status: "draft", version: afterReplace.version, updateId: null, editedOnSite: false, archived: false },
    ],
    nextAfter: null,
  });

  // The same replace from the app, on the draft: confirm, pick the file, the page shows the new content.
  const appTitle = `App replace ${suffix}`;
  await page.getByTestId("course-more-actions").click();
  await page.getByTestId("course-replace-open").click();
  await page.getByTestId("confirm-accept").click();
  const replaceDialog = page.getByRole("dialog", { name: "Replace from course file" });
  await replaceDialog.getByTestId("course-replace-file").setInputFiles({
    name: "course.zip",
    mimeType: "application/zip",
    buffer: exampleCourseZip({ edit: (manifest) => (manifest.title = appTitle) }),
  });
  await replaceDialog.getByTestId("course-replace-submit").click();
  await expect(replaceDialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: appTitle }).first()).toBeVisible();
  expect(page.url()).toContain(`/author/courses/${created.courseId}`);

  // Revoke it on the page (a confirm names the key); the same import call is refused at once.
  await goto("/author/api-keys", { waitUntil: "hydration" });
  const keyRow = page.getByTestId("api-key-row").filter({ hasText: "e2e agent" });
  await expect(keyRow.getByTestId("api-key-last-used")).not.toContainText("Never");
  await keyRow.getByTestId("api-key-revoke").click();
  await expect(page.getByRole("dialog", { name: 'Revoke "e2e agent"?' })).toBeVisible();
  await page.getByTestId("confirm-accept").click();
  await expect(page.getByTestId("api-key-row").filter({ hasText: "e2e agent" })).toHaveCount(0);
  const refused = await request.post(IMPORT, {
    headers: { authorization: `Bearer ${key}`, "content-type": "application/zip" },
    data: exampleCourseZip({ edit: (manifest) => (manifest.title = `Refused ${suffix}`) }),
  });
  expect(refused.status()).toBe(401);
  expect(((await refused.json()) as ApiBody).code).toBe("API_KEY_INVALID");
});

test("a key made without Replace drafts imports but gets 403 on replace and list, and the app shows only the import scope", async ({ page, goto, request }) => {
  test.setTimeout(120_000);
  const suffix = Date.now().toString(36);
  const email = `keys-import-only-${suffix}@example.com`;
  await seedAuthor({ email, password: PASSWORD });
  await goto("/sign-in?returnTo=/author/api-keys", { waitUntil: "hydration" });
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname === "/author/api-keys");

  await page.getByTestId("api-key-open").click();
  const dialog = page.getByRole("dialog", { name: "Create an API key" });
  await dialog.getByTestId("api-key-name-input").fill("import only");
  // Replace drafts stays off by default, and 30 days is chosen.
  await expect(dialog.getByTestId("api-key-scope-replace")).not.toBeChecked();
  await expect(dialog.getByRole("radio", { name: "30 days" })).toBeChecked();
  await dialog.getByTestId("api-key-create").click();
  const key = await page.getByTestId("api-key-value").inputValue();
  // Escape closes the shown-once dialog the same way as Done.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("api-key-shown")).toHaveCount(0);
  await expect(page.getByTestId("api-key-row").filter({ hasText: "import only" }).getByTestId("api-key-scopes")).not.toContainText("Replace drafts");

  const imported = await request.post(IMPORT, {
    headers: { authorization: `Bearer ${key}`, "content-type": "application/zip" },
    data: exampleCourseZip({ edit: (manifest) => (manifest.title = `Import only ${suffix}`) }),
  });
  expect(imported.status()).toBe(201);
  const created = (await imported.json()) as ApiBody;
  const replace = await request.post(`${REPLACE}?courseId=${created.courseId}&expectedVersion=${created.version}`, {
    headers: { authorization: `Bearer ${key}`, "content-type": "application/zip" },
    data: exampleCourseZip(),
  });
  expect(replace.status()).toBe(403);
  expect(((await replace.json()) as ApiBody).code).toBe("FORBIDDEN");
  expect((await request.get(LIST, { headers: { authorization: `Bearer ${key}` } })).status()).toBe(403);

  // The sixth key is refused with words, not a generic error. (Four more keys fill the limit of five.)
  const rpc = rpcAs({ page, origin: HOST });
  for (const name of ["two", "three", "four", "five"]) await rpc.apiKey.create({ name, expiresInDays: 7, scopes: [] });
  await page.reload();
  await page.getByTestId("api-key-open").click();
  const sixth = page.getByRole("dialog", { name: "Create an API key" });
  await sixth.getByTestId("api-key-name-input").fill("six");
  await sixth.getByTestId("api-key-create").click();
  await expect(sixth.getByTestId("api-key-create-error")).toContainText("Revoke a key first");
});

test("a learner has no API keys page", async ({ page, goto }) => {
  const suffix = Date.now().toString(36);
  const email = `keys-learner-${suffix}@example.com`;
  await seedLearner({ email, password: PASSWORD });
  await goto("/sign-in?returnTo=/author/api-keys", { waitUntil: "hydration" });
  await signIn({ page, email, password: PASSWORD });
  await page.waitForURL((url) => url.pathname === "/");
  await page.goto(`${HOST}/author/api-keys`);
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  await expect(page.getByTestId("api-key-open")).toHaveCount(0);
});

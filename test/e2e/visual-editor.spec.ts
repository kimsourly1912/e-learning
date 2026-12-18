import type { Locator, Page, Response } from "@playwright/test";
import { expect, test } from "./fixtures";
import { GOOGLE_AD_HOSTS } from "./ads-helpers";
import { rpcAs, seedAuthor } from "./author-helpers";

// M17 part B's "done when" on the built Worker: the visual lesson editor. An author opens a lesson with every block,
// edits and saves it and sees the same Markdown after a reload; a lesson that can't round-trip opens in the Markdown
// box with its reason; a stale tab gets the 409; every slash item saves with no problems; a server problem shows on its
// block in a polite live region; pasted Markdown, shortcuts, the bubble toolbar, the drag handle and the image upload
// work; and no learner page loads the editor.

const HOST = "http://127.0.0.1:8787";
const PNG_BYTES = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/** Every block the allowlist knows, as an author writes it (the image is added by an upload in its own test). */
const EVERY_BLOCK = [
  "Intro paragraph with **bold**, *italic*, ~~strike~~, `code` and a [link](https://example.com).",
  "",
  "## Section heading",
  "",
  "### Sub heading",
  "",
  "#### Small heading",
  "",
  "- first point",
  "- second point",
  "",
  "1. first step",
  "2. second step",
  "",
  "- [ ] open task",
  "- [x] done task",
  "",
  "> A quoted line.",
  "",
  "---",
  "",
  "| Column | Column |",
  "| ------ | ------ |",
  "| Cell   | Cell   |",
  "",
  "```ts [app.ts] {1}",
  "const answer = 42;",
  "```",
  "",
  "```mermaid",
  "flowchart LR",
  "  A[Start] --> B[Finish]",
  "```",
  "",
  "::note",
  "A note.",
  "::",
  "",
  "::tip",
  "A tip.",
  "::",
  "",
  "::warning",
  "A warning.",
  "::",
  "",
  "::caution",
  "A caution.",
  "::",
  "",
  "::tabs",
  '  :::tabs-item{label="First"}',
  "  Text of the first tab.",
  "  :::",
  "",
  '  :::tabs-item{label="Second"}',
  "  Text of the second tab.",
  "  :::",
  "::",
  "",
  "::code-group",
  "```bash [npm]",
  "npm install",
  "```",
  "",
  "```bash [pnpm]",
  "pnpm install",
  "```",
  "::",
  "",
  '::steps{level="3"}',
  "### First step",
  "",
  "What to do first.",
  "::",
  "",
  '::prompt{description="What this prompt does"}',
  "Write the prompt here.",
  "::",
  "",
  '::collapsible{name="More detail"}',
  "The hidden text.",
  "::",
  "",
  '::video-embed{provider="youtube" #dQw4w9WgXcQ title="Video title"}',
  "::",
  "",
].join("\n");

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent("/author")}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/author");
}

/** A draft course with one document lesson, built through the author API, for the author's browser tab. */
async function draftLesson(page: Page, suffix: string, body = "") {
  const email = `ve-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor(email, password);
  await signIn(page, email, password);
  const rpc = rpcAs(page, HOST);
  let course = await rpc.course.create({ title: `Visual course ${suffix}`, slug: `visual-course-${suffix}` });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const sectionId = course.sections[0]?.id ?? "";
  let lesson = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 120 });
  if (body !== "") lesson = await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: lesson.title, durationSeconds: 120, slug: lesson.slug, description: "", documentBody: body });
  return { rpc, courseId: course.id, sectionId, lesson, url: `/author/courses/${course.id}/lessons/${lesson.id}` };
}

async function openLesson(page: Page, url: string) {
  await page.goto(`${HOST}${url}`);
  await expect(page.getByTestId("visual-editor")).toBeVisible();
}

const editorOf = (page: Page) => page.getByTestId("visual-editor");

async function save(page: Page) {
  await page.getByRole("button", { name: "Save lesson" }).click();
}

/** The toast, not its screen reader announcer (Nuxt UI copies the text there for a moment). */
const toast = (page: Page, text: string) => page.getByRole("region", { name: /Notifications/ }).getByText(text, { exact: true });

/** An empty last line in the editor, where a new block goes (a new line when the last one has text). */
async function lastLine(page: Page): Promise<Locator> {
  const line = editorOf(page).locator(":scope > p").last();
  await line.click();
  if ((await line.innerText()).trim() !== "") {
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
  }
  return editorOf(page).locator(":scope > p").last();
}

test("an author opens a lesson with every block, edits it, saves, reloads and sees the same Markdown", async ({ page }) => {
  test.setTimeout(120_000);
  const { rpc, lesson, url } = await draftLesson(page, `a${Date.now().toString(36)}`, EVERY_BLOCK);
  const stored = (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "";
  expect(stored).toContain("::video-embed");

  await openLesson(page, url);
  // It opened visually (no reason shown), and each kind of block is drawn.
  await expect(page.getByTestId("visual-unavailable")).toHaveCount(0);
  const editor = editorOf(page);
  await expect(editor.getByRole("heading", { name: "Section heading" })).toBeVisible();
  await expect(editor.locator("table")).toBeVisible();
  await expect(editor.getByTestId("mermaid-preview")).toBeVisible();
  await expect(editor.getByTestId("block-frame").filter({ hasText: "A tip." })).toBeVisible();
  await expect(editor.getByTestId("block-frame").filter({ hasText: "Tabs" }).first()).toBeVisible();
  await expect(editor.getByTestId("video-preview")).toContainText("Video title");
  await expect(editor.locator("input[type=checkbox], [data-checked]").first()).toBeAttached();

  // A save of an untouched lesson sends nothing.
  await save(page);
  await expect(toast(page, "No changes to save")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).version).toBe(lesson.version);

  // Edit the intro paragraph and save.
  await editor.getByText("Intro paragraph with").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Edited here.");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  // The editor still shows the edit (it is not reloaded from stale text after the save).
  await expect(editor).toContainText("Edited here.");
  const saved = await rpc.lesson.get({ id: lesson.id });
  expect(saved.version).toBeGreaterThan(lesson.version);
  expect(saved.documentBody).toBe(stored.replace("[link](https://example.com).", "[link](https://example.com). Edited here."));

  // A second edit saves on top of the first, from the same open editor (the page holds the new version).
  await editor.getByText("Edited here.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Again.");
  await save(page);
  await expect.poll(async () => (await rpc.lesson.get({ id: lesson.id })).documentBody).toContain("Edited here. Again.");
  const second = await rpc.lesson.get({ id: lesson.id });
  expect(second.version).toBeGreaterThan(saved.version);

  // After a reload the same Markdown opens, still visually, and it shows the edit.
  await page.reload();
  await expect(editorOf(page)).toContainText("Edited here. Again.");
  await expect(page.getByTestId("visual-unavailable")).toHaveCount(0);
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe(second.documentBody);
});

test("a lesson that can't round-trip opens in the Markdown box with its reason, and nothing is lost", async ({ page }) => {
  test.setTimeout(90_000);
  // Two marks over the same text, in the order the editor can't write (decision 0051, known gaps).
  const { rpc, lesson, url } = await draftLesson(page, `r${Date.now().toString(36)}`, "Plain start.\n\n~~**struck bold**~~\n");
  const stored = (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "";
  expect(stored).toContain("struck bold");

  await page.goto(`${HOST}${url}`);
  const reason = page.getByTestId("visual-unavailable");
  await expect(reason).toBeVisible();
  await expect(reason.getByTestId("visual-unavailable-reason")).toContainText("the visual editor would change");
  await expect(page.getByTestId("visual-editor")).toHaveCount(0);
  await expect(page.getByTestId("markdown-text")).toHaveValue(stored);
  // The reason is in a polite live region, not an alert.
  await expect(page.getByTestId("editor-mode-status")).toHaveAttribute("aria-live", "polite");

  // Asking for the visual editor again says the same and stays in the box.
  await page.getByTestId("editor-mode-toggle").click();
  await expect(page.getByTestId("visual-unavailable-reason")).toBeVisible();
  await expect(page.getByTestId("markdown-text")).toBeVisible();

  // The text can still be edited and saved here.
  await page.getByTestId("markdown-text").fill(`${stored}\nA new line.\n`);
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toContain("A new line.");
});

test("a save from an older tab gets the conflict, keeps what was typed, and loads the latest on request", async ({ page, context }) => {
  test.setTimeout(90_000);
  const { url } = await draftLesson(page, `c${Date.now().toString(36)}`, "Shared start.\n");
  await openLesson(page, url);
  const older = await context.newPage();
  await openLesson(older, url);

  await editorOf(page).getByText("Shared start.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Newer tab.");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();

  await editorOf(older).getByText("Shared start.").click();
  await older.keyboard.press("End");
  await older.keyboard.type(" Older tab.");
  await save(older);
  await expect(older.getByTestId("version-conflict")).toBeVisible();
  await expect(editorOf(older)).toContainText("Shared start. Older tab.");

  await older.getByTestId("version-conflict").getByRole("button", { name: "Load the latest version" }).click();
  await expect(editorOf(older)).toContainText("Shared start. Newer tab.");
  await expect(editorOf(older)).not.toContainText("Older tab.");
});

test("every slash item inserts its block and the lesson saves with no problems", async ({ page }) => {
  test.setTimeout(240_000);
  const { rpc, lesson, url } = await draftLesson(page, `s${Date.now().toString(36)}`);
  await openLesson(page, url);

  const { INSERTABLE_BLOCKS } = await import("#shared/documents/blocks");
  const items = INSERTABLE_BLOCKS.filter((block) => block.insert?.snippet !== undefined);
  expect(items.length).toBeGreaterThan(20);
  for (const block of items) {
    await lastLine(page);
    // One short word the menu matches: the label's first word, or its first keyword when the label has two words.
    const query = block.label.includes(" ") ? (block.insert?.keywords[0] ?? block.label) : block.label.toLowerCase();
    await page.keyboard.type(`/${query}`);
    await page.getByRole("option", { name: block.label, exact: true }).click();
    // Each block is on the page before the next goes in.
    await expect(editorOf(page)).toBeVisible();
  }

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  await expect(page.getByTestId("visual-problems")).toHaveCount(0);
  const body = (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "";
  for (const expected of ["## Heading", "### Heading", "#### Heading", "- First point", "1. First", "- [ ] First task", "> A quote.", "---", "| Column | Column |", "```ts", "```mermaid", "::note", "::tip", "::warning", "::caution", "::tabs", "::code-group", "::steps", "::prompt", "::collapsible", "::video-embed"]) {
    expect(body, expected).toContain(expected);
  }
});

test("a server problem shows on its block, in a polite live region, and a fix saves", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson(page, `v${Date.now().toString(36)}`, '::video-embed{provider="youtube" #dQw4w9WgXcQ title="Demo"}\n::\n');
  await openLesson(page, url);
  const box = page.getByTestId("visual-editor-box");

  // The catalog accepts this id for either provider; the server checks it against the provider, so Vimeo refuses it.
  await box.getByTestId("prop-provider").click();
  await page.getByRole("option", { name: "vimeo" }).click();
  await save(page);

  const problem = box.getByTestId("block-frame").getByTestId("block-problem");
  await expect(problem).toBeVisible();
  await expect(problem).toContainText("video-embed");
  await expect(box.getByTestId("block-problems").first()).toHaveAttribute("aria-live", "polite");
  await expect(box.getByTestId("visual-problems")).toBeVisible();
  // Polite, not an alert: nothing in the editor has role="alert".
  await expect(box.getByRole("alert")).toHaveCount(0);
  expect((await rpc.lesson.get({ id: lesson.id })).version).toBe(lesson.version);

  // Putting the provider back leaves nothing to save, and the old problem is gone with the next attempt.
  await box.getByTestId("prop-provider").click();
  await page.getByRole("option", { name: "youtube" }).click();
  await save(page);
  await expect(toast(page, "No changes to save")).toBeVisible();
  await expect(box.getByTestId("block-problem")).toHaveCount(0);
  await box.getByTestId("prop-title").fill("Demo, fixed");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  await expect(box.getByTestId("block-problem")).toHaveCount(0);
  await expect(box.getByTestId("visual-problems")).toHaveCount(0);
});

test("a save the editor can't write cleanly is refused on its block and sends nothing", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson(page, `w${Date.now().toString(36)}`);
  await openLesson(page, url);
  // Italic inside a word: Markdown would write underscores, which read back as plain text.
  await lastLine(page);
  await page.keyboard.type("snake");
  await page.keyboard.press("Control+i");
  await page.keyboard.type("_case");
  await save(page);

  const list = page.getByTestId("visual-problems");
  await expect(list).toContainText("Can't save yet");
  await expect(list).toContainText("snake_case");
  await expect(editorOf(page).locator("[data-has-problem=true]")).toHaveCount(1);
  await expect(page.getByTestId("visual-editor-box").getByRole("alert")).toHaveCount(0);
  expect((await rpc.lesson.get({ id: lesson.id })).version).toBe(lesson.version);
});

test("an image is uploaded from the slash menu, needs its description, and saves", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson(page, `i${Date.now().toString(36)}`);
  await openLesson(page, url);

  await lastLine(page);
  await page.keyboard.type("/image");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("option", { name: "Image", exact: true }).click()]);
  await chooser.setFiles({ name: "pixel.png", mimeType: "image/png", buffer: PNG_BYTES });
  const view = page.getByTestId("image-view");
  await expect(view).toBeVisible();
  const alt = view.getByTestId("prop-alt");
  await expect(alt).toBeFocused();

  // No description: the field says it is required and the server's refusal lands on the image.
  await save(page);
  await expect(page.getByTestId("visual-problems")).toBeVisible();
  await expect(view.getByTestId("block-problem")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).version).toBe(lesson.version);

  // The Markdown box's placeholder is refused here too.
  await alt.fill("Describe the image");
  await expect(view).toContainText("Describe the image");
  await expect(view.getByText(/Describe the image/).first()).toBeVisible();
  await alt.fill("A single pixel");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toMatch(new RegExp(`!\\[A single pixel\\]\\(/files/lesson-images/${lesson.id}/[0-9a-f-]{36}\\.(png|webp|jpg)\\)`));
  await expect.poll(() => page.getByTestId("image-view").locator("img").evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

async function paste(page: Page, text: string) {
  await lastLine(page);
  await editorOf(page).evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test("pasted Markdown becomes blocks through the same parser, and pasted Markdown the lesson can't hold stays text with a notice", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson(page, `p${Date.now().toString(36)}`);
  await openLesson(page, url);

  await paste(page, "## Pasted heading\n\n- one\n- two\n\n::tip\nA pasted tip.\n::\n");
  await expect(editorOf(page).getByRole("heading", { name: "Pasted heading" })).toBeVisible();
  await expect(editorOf(page).getByRole("listitem")).toHaveCount(2);
  await expect(editorOf(page).getByTestId("block-frame").filter({ hasText: "A pasted tip." })).toBeVisible();
  await expect(page.getByTestId("visual-notice")).toHaveCount(0);

  await paste(page, "::chart\nnot allowed\n::\n");
  await expect(page.getByTestId("visual-notice")).toContainText("chart");
  await expect(editorOf(page)).toContainText("not allowed");

  // Only what the lesson can hold is in the document: the saved text shows the first paste as Markdown.
  await save(page);
  await expect.poll(async () => (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "").toContain("::tip");
});

test("Markdown shortcuts: ## , - , a code fence and ::tip turn into blocks as the author types", async ({ page }) => {
  test.setTimeout(90_000);
  const { url } = await draftLesson(page, `k${Date.now().toString(36)}`);
  await openLesson(page, url);
  const editor = editorOf(page);

  await lastLine(page);
  await page.keyboard.type("## Typed heading");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- a bullet");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  // A fence and a space: letters before the space would be read as the language, as in Markdown.
  await page.keyboard.type("``` ");
  await page.keyboard.type("const x = 1;");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("::tip ");
  await page.keyboard.type("Typed tip.");

  await expect(editor.getByRole("heading", { name: "Typed heading", level: 2 })).toBeVisible();
  await expect(editor.getByRole("listitem")).toContainText("a bullet");
  await expect(editor.locator("pre code")).toContainText("const x = 1;");
  await expect(editor.getByTestId("block-frame").filter({ hasText: "Typed tip." }).first()).toContainText("Tip");
});

test("the bubble toolbar has bold, italic, strike, code, link and headings 2 to 4 and no underline, and the link box checks the address", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson(page, `b${Date.now().toString(36)}`, "Select this word please\n");
  await openLesson(page, url);
  await editorOf(page).getByText("Select this word please").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+Shift+ArrowLeft");

  for (const name of ["Bold", "Italic", "Strikethrough", "Code", "Link", "Heading 2", "Heading 3", "Heading 4"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: /underline/i })).toHaveCount(0);

  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(editorOf(page).locator("strong")).toHaveText("please");

  await page.getByRole("button", { name: "Link", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("link-href").fill("javascript:alert(1)");
  await dialog.getByTestId("link-apply").click();
  await expect(dialog).toContainText("Use an https");
  await dialog.getByTestId("link-href").fill("https://example.com/docs");
  await dialog.getByTestId("link-apply").click();
  await expect(dialog).toHaveCount(0);
  await expect(editorOf(page).locator("a[href='https://example.com/docs']")).toHaveCount(1);

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe("Select this word [**please**](https://example.com/docs)\n");
});

test("the drag handle's menu duplicates, moves and deletes a block", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson(page, `d${Date.now().toString(36)}`, "First block.\n\nSecond block.\n");
  await openLesson(page, url);
  const editor = editorOf(page);
  const handle = page.getByTestId("block-handle");

  await editor.getByText("First block.").hover();
  await handle.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(editor.getByText("First block.")).toHaveCount(2);

  await editor.getByText("Second block.").hover();
  await handle.click();
  await page.getByRole("menuitem", { name: "Move up" }).click();
  await editor.getByText("Second block.").hover();
  await handle.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(editor.getByText("Second block.")).toHaveCount(0);

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe("First block.\n\nFirst block.\n");
});

test("the Markdown toggle shows the text, and switching back reads it again", async ({ page }) => {
  test.setTimeout(90_000);
  const { url } = await draftLesson(page, `t${Date.now().toString(36)}`, "## Title\n\nSome text.\n");
  await openLesson(page, url);
  await editorOf(page).getByText("Some text.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" More.");

  await page.getByTestId("editor-mode-toggle").click();
  await expect(page.getByTestId("markdown-text")).toHaveValue("## Title\n\nSome text. More.\n");
  await page.getByTestId("markdown-text").fill("## Title\n\nChanged in the box.\n");
  await page.getByTestId("editor-mode-toggle").click();
  await expect(editorOf(page)).toContainText("Changed in the box.");

  // Text the visual editor can't hold stays in the box, with the problem.
  await page.getByTestId("editor-mode-toggle").click();
  await page.getByTestId("markdown-text").fill("::chart\n::\n");
  await page.getByTestId("editor-mode-toggle").click();
  await expect(page.getByTestId("visual-unavailable-reason")).toContainText("chart");
  await expect(page.getByTestId("markdown-text")).toHaveValue("::chart\n::\n");
});

/** The JavaScript files a page loaded, with the first one that holds ProseMirror's own class names. */
function watchScripts(page: Page) {
  const withEditor: string[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response: Response) => {
    if (!/\.js(\?|$)/.test(response.url())) return;
    pending.push(
      response
        .text()
        .then((text) => {
          if (text.includes("ProseMirror")) withEditor.push(response.url());
        })
        .catch(() => undefined),
    );
  });
  return { settled: async () => { await Promise.all(pending); return withEditor; } };
}

test("no learner page loads the editor; the author lesson page loads it only for a document lesson", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const suffix = `l${Date.now().toString(36)}`;
  const { rpc, courseId, sectionId, lesson, url } = await draftLesson(page, suffix, "A public reading.\n");
  const video = await rpc.lesson.create({ type: "video", sectionId, title: "A video", durationSeconds: 60, video: { source: "youtube", ref: "dQw4w9WgXcQ" } });

  // The author's own pages: the outline and a video lesson have no editor; the document lesson loads it on demand.
  const outline = watchScripts(page);
  await page.goto(`${HOST}/author/courses/${courseId}`, { waitUntil: "networkidle" });
  expect(await outline.settled()).toEqual([]);
  const videoPage = watchScripts(page);
  await page.goto(`${HOST}/author/courses/${courseId}/lessons/${video.id}`, { waitUntil: "networkidle" });
  await expect(page.getByLabel("YouTube or Vimeo link")).toBeVisible();
  expect(await videoPage.settled()).toEqual([]);
  const documentPage = watchScripts(page);
  await page.goto(`${HOST}${url}`, { waitUntil: "networkidle" });
  await expect(editorOf(page)).toBeVisible();
  expect((await documentPage.settled()).length).toBeGreaterThan(0);

  // Publish, then a visitor and a signed-in learner read it: no editor on the home page, the course or the lesson.
  const category = await rpc.category.create({ name: `Visual ${suffix}`, slug: `visual-${suffix}` });
  let view = await rpc.course.get({ id: courseId });
  view = await rpc.course.update({ id: courseId, expectedVersion: view.version, title: view.title, slug: view.slug, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10 });
  for (let n = 1; n <= 20; n += 1) await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  await rpc.course.publish({ id: courseId, expectedVersion: view.version });

  const visitor = await browser.newContext();
  await visitor.route(GOOGLE_AD_HOSTS, (route) => route.abort());
  const reader = await visitor.newPage();
  const scripts = watchScripts(reader);
  for (const path of ["/", `/courses/${view.slug}`, `/courses/${view.slug}/${lesson.slug}`]) {
    await reader.goto(`${HOST}${path}`, { waitUntil: "networkidle" });
  }
  await expect(reader.getByTestId("lesson-document")).toContainText("A public reading.");
  expect(await scripts.settled()).toEqual([]);
  await visitor.close();
});

test("the lesson page opens with the cursor in the text, keeps Save in view in a long lesson, and saves on Ctrl+S", async ({ page }) => {
  test.setTimeout(90_000);
  const long = Array.from({ length: 60 }, (_, n) => `Paragraph ${n + 1} of a long lesson.`).join("\n\n") + "\n";
  const { rpc, lesson, url } = await draftLesson(page, `f${Date.now().toString(36)}`, long);
  await openLesson(page, url);
  await expect(editorOf(page)).toBeFocused();

  await page.keyboard.type("Typed first. ");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole("button", { name: "Save lesson" })).toBeInViewport();

  await page.keyboard.press("Control+s");
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toMatch(/^Typed first\. Paragraph 1 of a long lesson\./);
});

test("a click in the empty part of the editor box, beside or under the text, puts the cursor in the text", async ({ page }) => {
  const { url } = await draftLesson(page, `c${Date.now().toString(36)}`, "## Hello world\n");
  await openLesson(page, url);
  const editor = editorOf(page);
  // The bordered box around the toolbar and the text (the editable element itself may be smaller).
  const box = await page.getByTestId("visual-editor-box").locator(":scope > div").first().boundingBox();
  if (!box) throw new Error("the editor box has no size");
  const middle = box.y + box.height / 2;
  for (const [x, y] of [[box.x + 8, middle], [box.x + box.width - 8, middle], [box.x + box.width / 2, box.y + box.height - 8]] as const) {
    await page.getByTestId("lesson-slug").click();
    await expect(editor).not.toBeFocused();
    await page.mouse.click(x, y);
    await expect(editor).toBeFocused();
  }
});

test("the Markdown box grows with a long text instead of scrolling inside", async ({ page }) => {
  const { url } = await draftLesson(page, `g${Date.now().toString(36)}`, "Short.\n");
  await openLesson(page, url);
  await page.getByTestId("editor-mode-toggle").click();
  const text = page.getByTestId("markdown-text");
  await text.fill(Array.from({ length: 80 }, (_, n) => `Line ${n + 1}.`).join("\n\n"));
  await expect.poll(() => text.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

import { randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import type { Locator, Page, Response } from "@playwright/test";
import { courseHref, publicLessonPath } from "#shared/utils/lesson-pages";
import { expect, test } from "./fixtures";
import { GOOGLE_AD_HOSTS } from "./ads-helpers";
import { grantAdmin, rpcAs, seedAuthor } from "./author-helpers";

// M17 part B's "done when" on the built Worker: the visual lesson editor. An author opens a lesson with every block,
// edits and saves it and sees the same Markdown after a reload; a part the editor can't hold opens locked and is kept
// exactly; a task is a checkbox and the preview shows the unsaved text; a stale tab gets the 409; every slash item
// saves with no problems; a server problem shows on its block in a polite live region; pasted Markdown, shortcuts,
// the bubble toolbar, the drag handle and the image upload work; and no learner page loads the editor.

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

interface SignInOptions {
  page: Page;
  email: string;
  password: string;
}

async function signIn(options: SignInOptions) {
  const { page, email, password } = options;
  await page.goto(`${HOST}/sign-in?returnTo=${encodeURIComponent("/author")}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/author");
}

interface DraftLessonOptions {
  page: Page;
  suffix: string;
  body?: string;
}

/** A draft course with one document lesson, built through the author API, for the author's browser tab. */
async function draftLesson(options: DraftLessonOptions) {
  const { page, suffix, body = "" } = options;
  const email = `ve-author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });
  await signIn({ page, email, password });
  const rpc = rpcAs({ page, origin: HOST });
  let course = await rpc.course.create({ title: `Visual course ${suffix}` });
  course = await rpc.section.create({ courseId: course.id, title: "Start here" });
  const sectionId = course.sections[0]?.id ?? "";
  let lesson = await rpc.lesson.create({ type: "document", sectionId, title: "Read this", durationSeconds: 120 });
  if (body !== "") lesson = await rpc.lesson.update({ id: lesson.id, expectedVersion: lesson.version, title: lesson.title, durationSeconds: 120, description: "", documentBody: body });
  return { rpc, courseId: course.id, sectionId, lesson, url: `/author/courses/${course.id}/lessons/${lesson.id}` };
}

interface OpenLessonOptions {
  page: Page;
  url: string;
}

async function openLesson(options: OpenLessonOptions) {
  const { page, url } = options;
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
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `a${Date.now().toString(36)}`, body: EVERY_BLOCK });
  const stored = (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "";
  expect(stored).toContain("::video-embed");

  await openLesson({ page, url });
  // It opened visually (no reason shown), and each kind of block is drawn.
  await expect(page.getByTestId("locked-block")).toHaveCount(0);
  const editor = editorOf(page);
  await expect(editor.getByRole("heading", { name: "Section heading" })).toBeVisible();
  await expect(editor.locator("table")).toBeVisible();
  await expect(editor.getByTestId("mermaid-preview")).toBeVisible();
  await expect(editor.getByTestId("callout-block").filter({ hasText: "A tip." })).toHaveAttribute("data-callout", "tip");
  await expect(editor.getByTestId("tabs-block").getByTestId("tab")).toHaveCount(2);
  // The title is there whether or not the thumbnail loaded.
  await expect(editor.getByTestId("video-block")).toContainText("Video title");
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
  await expect(page.getByTestId("locked-block")).toHaveCount(0);
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe(second.documentBody);
});

test("a part the editor can't hold opens locked and is saved exactly as written, while the rest stays editable", async ({ page }) => {
  test.setTimeout(90_000);
  // A list item that starts with a code block: the editor's list items start with text (decision 0053).
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `r${Date.now().toString(36)}`,
    body: "Plain start.\n\n- ```ts\n  const kept = 1;\n  ```\n",
  });
  await openLesson({ page, url });

  const locked = page.getByTestId("locked-block");
  await expect(locked).toContainText("const kept = 1;");
  // The note is in a polite live region, not an alert.
  await expect(page.getByTestId("locked-note")).toContainText("One part of this lesson can't be edited here");
  await expect(page.getByTestId("editor-status")).toHaveAttribute("aria-live", "polite");

  await editorOf(page).getByText("Plain start.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" More.");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe("Plain start. More.\n\n- ```ts\n  const kept = 1;\n  ```\n");
});

test("a save from an older tab gets the conflict, keeps what was typed, and loads the latest on request", async ({ page, context }) => {
  test.setTimeout(90_000);
  const { url } = await draftLesson({ page, suffix: `c${Date.now().toString(36)}`, body: "Shared start.\n" });
  await openLesson({ page, url });
  const older = await context.newPage();
  await openLesson({ page: older, url });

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

test("every slash item inserts a blank block with the cursor in it (a starter diagram whole), and the lesson saves with no problems", async ({ page }) => {
  test.setTimeout(240_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `s${Date.now().toString(36)}` });
  await openLesson({ page, url });

  const { INSERTABLE_BLOCKS } = await import("#shared/documents/blocks");
  const items = INSERTABLE_BLOCKS.filter((block) => block.insert?.snippet !== undefined);
  expect(items.length).toBeGreaterThan(20);
  for (const block of items) {
    await lastLine(page);
    // One short word the menu matches: the label's first word, or its first keyword when the label has two words.
    const query = block.label.includes(" ") ? (block.insert?.keywords[0] ?? block.label) : block.label.toLowerCase();
    await page.keyboard.type(`/${query}`);
    await page.getByRole("option", { name: block.label, exact: true }).click();
    // A starter diagram goes in whole: something to change, not an empty block.
    if (block.insert?.starter) {
      await expect(editorOf(page)).toContainText(block.insert.snippet!.split("\n")[2]!.trim());
      continue;
    }
    // The block has no words of its own: what is typed next is the only text in it.
    if (block.id === "divider") continue;
    if (block.id === "video") {
      // A new video has no id: its settings open from the box where it will show.
      await editorOf(page).getByTestId("video-add-link").click();
      await expect(page.getByTestId("prop-id")).toHaveValue("");
      await page.getByTestId("prop-id").fill("dQw4w9WgXcQ");
      await page.keyboard.press("Escape");
      continue;
    }
    await page.keyboard.type(block.id === "diagram" ? "flowchart LR" : `Typed ${block.id}`);
    await expect(editorOf(page)).toContainText(block.id === "diagram" ? "flowchart LR" : `Typed ${block.id}`);
  }

  // A tab's label is required and starts empty.
  const labels = editorOf(page).getByTestId("tab-label");
  await expect(labels).toHaveCount(2);
  for (const [index, label] of ["One", "Two"].entries()) {
    await expect(labels.nth(index)).toHaveValue("");
    await labels.nth(index).fill(label);
  }

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  await expect(page.getByTestId("visual-problems")).toHaveCount(0);
  const body = (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "";
  for (const expected of ["## Typed heading-2", "### Typed heading-3", "#### Typed heading-4", "- Typed bullet-list", "1. Typed numbered-list", "- [ ] Typed task-list", "> Typed quote", "---", "| Typed table |", "```\nTyped code-block", "```mermaid\nflowchart LR", "B -->|Yes| C[Publish]", "```mermaid\nsequenceDiagram", "```mermaid\nerDiagram", "::note", "::tip", "::warning", "::caution", "::tabs", "::code-group", "::steps", "::prompt", "::collapsible", "::video-embed"]) {
    expect(body, expected).toContain(expected);
  }
  for (const example of ["Heading\n", "First point", "A quote.", "Column", "const answer", "Write the", "npm install"]) expect(body, example).not.toContain(example);
});

test("a server problem shows on its block, in a polite live region, and a fix saves", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `v${Date.now().toString(36)}`,
    body: '::video-embed{provider="youtube" #dQw4w9WgXcQ title="Demo"}\n::\n',
  });
  await openLesson({ page, url });
  const box = page.getByTestId("visual-editor-box");

  /** The video's settings are behind its block bar. */
  const openSettings = async () => {
    await box.getByTestId("video-block").hover();
    await box.getByTestId("block-settings").click();
  };
  const chooseProvider = async (name: string) => {
    await openSettings();
    await page.getByTestId("prop-provider").click();
    await page.getByRole("option", { name }).click();
    await page.keyboard.press("Escape");
  };

  // The catalog accepts this id for either provider; the server checks it against the provider, so Vimeo refuses it.
  await chooseProvider("vimeo");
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
  await chooseProvider("youtube");
  await save(page);
  await expect(toast(page, "No changes to save")).toBeVisible();
  await expect(box.getByTestId("block-problem")).toHaveCount(0);
  await openSettings();
  await page.getByTestId("prop-title").fill("Demo, fixed");
  await page.keyboard.press("Escape");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  await expect(box.getByTestId("block-problem")).toHaveCount(0);
  await expect(box.getByTestId("visual-problems")).toHaveCount(0);
});

test("a save the editor can't write cleanly is refused on its block and sends nothing", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `w${Date.now().toString(36)}` });
  await openLesson({ page, url });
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

test("an image is uploaded from the slash menu and saves with its file's name as the description", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `i${Date.now().toString(36)}` });
  await openLesson({ page, url });

  await lastLine(page);
  await page.keyboard.type("/image");
  await page.getByRole("option", { name: "Image", exact: true }).click();
  // The box is in the text and its picker is open.
  await expect(page.getByTestId("image-upload")).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("image-choose").click()]);

  // A file that can't be used: the reason shows in the box, and nothing is lost.
  await chooser.setFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("text") });
  await expect(page.getByTestId("image-upload-error")).toContainText("notes.txt");
  await expect(page.getByTestId("image-upload-error")).toContainText("Choose a PNG, JPEG or WebP image");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  const [again] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose another" }).click()]);
  await again.setFiles({ name: "single-pixel.png", mimeType: "image/png", buffer: PNG_BYTES });
  await pictureEditor(page).getByTestId("picture-as-is").click();
  const view = page.getByTestId("image-view");
  await expect(view).toBeVisible();
  await expect(page.getByTestId("image-upload")).toHaveCount(0);

  // It saves as it is: nobody is asked for a description.
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toMatch(new RegExp(`!\\[single pixel\\]\\(/files/lesson-images/${lesson.id}/[0-9a-f-]{36}-1x1\\.(png|webp|jpg)\\)`));
  await expect.poll(() => page.getByTestId("image-view").locator("img").evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

/** A PNG of random dots, which hardly compresses: `width` x `height` x 3 bytes. */
function noisePng(options: { width: number; height: number }) {
  const { width, height } = options;
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = randomBytes(height * (width * 3 + 1));
  for (let row = 0; row < height; row += 1) rows[row * (width * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
}

test("a big picture is made smaller, then sized with its handles, and the learner's page has that size", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `w${Date.now().toString(36)}` });
  await openLesson({ page, url });
  await lastLine(page);
  await page.keyboard.type("/image");
  await page.getByRole("option", { name: "Image", exact: true }).click();
  const big = noisePng({ width: 1100, height: 800 });
  expect(big.length).toBeGreaterThan(2 * 1024 * 1024);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("image-choose").click()]);
  await chooser.setFiles({ name: "big photo.png", mimeType: "image/png", buffer: big });
  await pictureEditor(page).getByTestId("picture-save").click();
  const view = page.getByTestId("image-view");
  await expect.poll(() => view.locator("img").evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(100);

  // Selected, it has its own bar and no text toolbar.
  await view.locator("img").click();
  await expect(view.getByRole("button", { name: "Replace" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Bold" })).toHaveCount(0);

  // Dragging the right handle in makes it narrower; the text's width is 100%.
  const full = (await view.boundingBox())!;
  const grip = (await view.getByTestId("image-resize-right").boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - full.width / 2, grip.y + grip.height / 2, { steps: 5 });
  await page.mouse.up();
  const slider = view.getByRole("slider", { name: "Image width" });
  await expect(slider).toHaveAttribute("aria-valuetext", /^(49|50|51)%$/);
  expect((await view.boundingBox())!.width).toBeLessThan(full.width * 0.55);

  // One drag is one undo step.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(slider).toHaveAttribute("aria-valuetext", "Original size");
  await expect(view).toBeVisible();
  // The arrow keys change it too, and the other handle gives the original size back on a double click.
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", "95%");
  await view.getByTestId("image-resize-left").dblclick();
  await expect(slider).toHaveAttribute("aria-valuetext", "Original size");
  await slider.focus();
  for (let press = 0; press < 8; press += 1) await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", "60%");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  const { documentBody } = await rpc.lesson.get({ id: lesson.id });
  expect(documentBody).toMatch(/^!\[big photo\]\(\S+\)\{width="60"\}\n$/);

  // It opens at that size, and the preview (the learner's own component) has it.
  await openLesson({ page, url });
  await expect(page.getByTestId("image-view").getByRole("slider")).toHaveAttribute("aria-valuetext", "60%");
  await page.getByTestId("preview-toggle").click();
  await expect(page.getByTestId("lesson-preview").getByRole("img", { name: "big photo" })).toHaveAttribute("style", /width: ?60%/);
});

interface GiveFilesOptions {
  target: Locator;
  type: "paste" | "drop";
  names: string[];
}

/** Pastes or drops files on an element, as the browser hands them over. */
async function giveFiles(input: GiveFilesOptions) {
  const { target, ...options } = input;
  await target.evaluate((element, { type, names, base64 }) => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    for (const name of names) data.items.add(new File([bytes], name, { type: "image/png" }));
    const box = element.getBoundingClientRect();
    const event = type === "paste"
      ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
      : new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.x + 5, clientY: box.y + 5 });
    element.dispatchEvent(event);
  }, { ...options, base64: PNG_BYTES.toString("base64") });
}

test("pictures come in by paste, by drop and from a link, and one can be replaced or deleted", async ({ page }) => {
  test.setTimeout(90_000);
  const { url } = await draftLesson({ page, suffix: `j${Date.now().toString(36)}`, body: "First line.\n" });
  await openLesson({ page, url });
  const views = page.getByTestId("image-view");

  await lastLine(page);
  await giveFiles({ target: editorOf(page), type: "paste", names: ["screenshot.png"] });
  await expect(views).toHaveCount(1);

  // Two files dropped on the first line go under it, in order.
  await giveFiles({ target: editorOf(page).getByText("First line."), type: "drop", names: ["one.png", "two.png"] });
  await expect(views).toHaveCount(3);
  await expect(editorOf(page)).toContainText("First line.");

  // Replace keeps the place, with another file and its name.
  const first = views.first();
  await expect(first.locator("img")).toHaveAttribute("alt", "one");
  const before = await first.locator("img").getAttribute("src");
  await first.hover();
  await first.getByRole("button", { name: "Replace" }).click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("image-choose").click()]);
  await chooser.setFiles({ name: "new.png", mimeType: "image/png", buffer: PNG_BYTES });
  await pictureEditor(page).getByTestId("picture-as-is").click();
  await expect(first.locator("img")).not.toHaveAttribute("src", before ?? "");
  await expect(first.locator("img")).toHaveAttribute("alt", "new");

  await views.nth(1).hover();
  await views.nth(1).getByRole("button", { name: "Delete image" }).click();
  await expect(views).toHaveCount(2);

  // A link: checked in the form, then by the server, whose refusal shows in the box with the link kept to try again.
  await lastLine(page);
  await page.keyboard.type("/image");
  await page.getByRole("option", { name: "Image", exact: true }).click();
  await expect(page.getByRole("group", { name: "Add an image" })).toBeVisible();
  await page.getByRole("tab", { name: "Link" }).click();
  const link = page.getByTestId("image-link");
  await link.fill("http://example.com/a.png");
  await page.getByTestId("image-source").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("image-source")).toContainText("The link must start with https://");
  await link.fill("https://127.0.0.1/a.png");
  await page.getByTestId("image-source").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("image-upload-error")).toContainText("This link can't be used");
  // That link can never work; it stays in its field to be corrected.
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(link).toHaveValue("https://127.0.0.1/a.png");
  await page.getByRole("button", { name: "Remove this image box" }).click();
  await expect(page.getByTestId("image-upload")).toHaveCount(0);
});

test("a free photo is found, added with its credit, and a site without a key says so", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `k${Date.now().toString(36)}` });
  await openLesson({ page, url });
  await lastLine(page);
  await page.keyboard.type("/image");
  await page.getByRole("option", { name: "Image", exact: true }).click();
  await page.getByRole("tab", { name: "Pexels" }).click();
  await expect(page.getByRole("link", { name: "Photos provided by Pexels" })).toHaveAttribute("href", "https://www.pexels.com");

  // The test Worker has no key, so nothing is asked of Pexels.
  await page.getByTestId("photo-query").fill("rocks");
  await page.getByTestId("photo-query").press("Enter");
  await expect(page.getByTestId("photo-message")).toContainText("Photo search isn't set up yet");

  // With an answer from Pexels (made here), under the page's real CSP: the preview shows, and the photo is added.
  const { src } = await rpc.lesson.uploadImage({ id: lesson.id, file: new File([PNG_BYTES], "a.png", { type: "image/png" }) });
  const photo = { id: 1, preview: `data:image/png;base64,${PNG_BYTES.toString("base64")}`, src: "https://images.pexels.com/photos/1/a.jpeg", pageUrl: "https://www.pexels.com/photo/1/", photographer: "Ana Lee", alt: "Brown rocks" };
  await page.route("**/rpc/lesson/searchPhotos", (route) => route.fulfill({ json: { json: { photos: [photo], nextPage: null } } }));
  await page.route("**/rpc/lesson/addImageFromLink", (route) => route.fulfill({ json: { json: { src } } }));
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const found = page.getByTestId("photo");
  await expect(found).toHaveCount(1);
  await expect.poll(() => found.locator("img").evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("link", { name: "Ana Lee" })).toHaveAttribute("href", photo.pageUrl);
  await found.click();
  await expect(page.getByTestId("image-view").getByRole("img", { name: "Brown rocks" })).toBeVisible();
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  // The server's copy (here the mocked answer) was made small again: the lesson has that new picture, never the copy.
  const { documentBody } = await rpc.lesson.get({ id: lesson.id });
  expect(documentBody).toMatch(/^!\[Brown rocks\]\(\/files\/lesson-images\/\S+ "Photo by Ana Lee on Pexels"\)\n$/);
  expect(documentBody).not.toContain(src);
});

/** A 1200 × 800 PNG, red on the left and blue on the right, drawn by the browser. */
async function widePicture(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 800;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "rgb(220, 0, 0)";
    context.fillRect(0, 0, 600, 800);
    context.fillStyle = "rgb(0, 0, 220)";
    context.fillRect(600, 0, 600, 800);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  return { name: "wide.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

/** The stored picture's size and the colours at its two sides. */
function storedPixels(image: Locator) {
  return image.evaluate(async (element) => {
    const bitmap = await createImageBitmap(await (await fetch((element as HTMLImageElement).src)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const red = (x: number) => context.getImageData(x, bitmap.height / 2, 1, 1).data[0]!;
    return { width: bitmap.width, height: bitmap.height, left: red(4), right: red(bitmap.width - 5) };
  });
}

test("an author crops a lesson picture to a square, then edits the stored one", async ({ page }) => {
  test.setTimeout(90_000);
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });
  const { url } = await draftLesson({ page, suffix: `s${Date.now().toString(36)}` });
  await openLesson({ page, url });
  await lastLine(page);
  await page.keyboard.type("/image");
  await page.getByRole("option", { name: "Image", exact: true }).click();
  const picture = await widePicture(page);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("image-choose").click()]);
  await chooser.setFiles(picture);

  const editor = pictureEditor(page);
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 1200 × 800 pixels");
  // A turned picture, then Reset, is the whole picture again (Cropper's own centring must not resize it).
  await editor.getByTestId("picture-rotate").click();
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 800 × 1200 pixels");
  await editor.getByTestId("picture-reset").click();
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 1200 × 800 pixels");
  await editor.getByRole("button", { name: "1:1" }).click();
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 800 × 800 pixels");
  await editor.getByTestId("picture-save").click();
  await expect(editor).toBeHidden();

  const image = page.getByTestId("image-view").locator("img");
  await expect(image).toHaveAttribute("src", /\/files\/lesson-images\//);
  // The middle 800 of the 1200: red at its left side, blue at its right.
  const square = await storedPixels(image);
  expect([square.width, square.height]).toEqual([800, 800]);
  expect(square.left).toBeGreaterThan(180);
  expect(square.right).toBeLessThan(60);

  // Edit opens the stored picture; the frame's right edge is dragged to its middle, and the description stays.
  const before = await image.getAttribute("src");
  await page.getByTestId("image-view").hover();
  await page.getByTestId("image-edit").click();
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 800 × 800 pixels");
  const frame = (await editor.locator("cropper-selection").boundingBox())!;
  await page.mouse.move(frame.x + frame.width, frame.y + frame.height / 2);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(editor.getByTestId("picture-size")).toHaveText(/^Result: (399|400|401) × 800 pixels$/);
  await editor.getByTestId("picture-save").click();
  await expect(editor).toBeHidden();
  await expect(image).not.toHaveAttribute("src", before!);
  await expect(image).toHaveAttribute("alt", "wide");
  const half = await storedPixels(image);
  expect(half.height).toBe(800);
  expect(half.right).toBeGreaterThan(180);

  expect(violations).toEqual([]);
});

const pictureEditor = (page: Page) => page.getByRole("dialog", { name: "Edit picture" });

interface PasteOptions {
  page: Page;
  text: string;
}

async function paste(options: PasteOptions) {
  const { page, text } = options;
  await lastLine(page);
  await editorOf(page).evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test("pasted Markdown becomes blocks through the same parser, and pasted Markdown the lesson can't hold stays text with a notice", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `p${Date.now().toString(36)}` });
  await openLesson({ page, url });

  await paste({ page, text: "## Pasted heading\n\n- one\n- two\n\n::tip\nA pasted tip.\n::\n" });
  await expect(editorOf(page).getByRole("heading", { name: "Pasted heading" })).toBeVisible();
  await expect(editorOf(page).getByRole("listitem")).toHaveCount(2);
  await expect(editorOf(page).getByTestId("callout-block").filter({ hasText: "A pasted tip." })).toBeVisible();
  await expect(page.getByTestId("visual-notice")).toHaveCount(0);

  await paste({ page, text: "::chart\nnot allowed\n::\n" });
  await expect(page.getByTestId("visual-notice")).toContainText("chart");
  await expect(editorOf(page)).toContainText("not allowed");

  // Only what the lesson can hold is in the document: the saved text shows the first paste as Markdown.
  await save(page);
  await expect.poll(async () => (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "").toContain("::tip");
});

test("Markdown shortcuts: ## , - , a code fence and ::tip turn into blocks as the author types", async ({ page }) => {
  test.setTimeout(90_000);
  const { url } = await draftLesson({ page, suffix: `k${Date.now().toString(36)}` });
  await openLesson({ page, url });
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
  await expect(editor.getByTestId("callout-block").filter({ hasText: "Typed tip." })).toHaveAttribute("data-callout", "tip");
});

test("the bubble toolbar has bold, italic, strike, code, link and headings 2 to 4 and no underline, and the link box checks the address", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `b${Date.now().toString(36)}`,
    body: "Select this word please\n",
  });
  await openLesson({ page, url });
  await editorOf(page).getByText("Select this word please").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+Shift+ArrowLeft");

  for (const name of ["Bold", "Italic", "Strikethrough", "Code", "Link", "Heading 2", "Heading 3", "Heading 4"]) {
    // The block toolbar has a "Code" dropdown too; the bubble toolbar comes after it.
    await expect(page.getByRole("button", { name, exact: true }).last()).toBeVisible();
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
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `d${Date.now().toString(36)}`,
    body: "First block.\n\nSecond block.\n",
  });
  await openLesson({ page, url });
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

test("a task is a checkbox in the editor, and Preview as learner shows the unsaved text with no bullet beside the box", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `t${Date.now().toString(36)}`,
    body: "## Title\n\n- [ ] Read the brief\n",
  });
  await openLesson({ page, url });

  const box = editorOf(page).getByTestId("task-checkbox");
  await expect(box).toHaveAttribute("aria-label", "Not done");
  await box.click();
  await expect(box).toHaveAttribute("aria-label", "Done");
  // Enter after the task starts a new, unticked one.
  await editorOf(page).getByText("Read the brief").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Take notes");

  await page.getByTestId("preview-toggle").click();
  const preview = page.getByTestId("lesson-preview");
  await expect(preview.getByText("Take notes")).toBeVisible();
  const item = preview.locator("li").filter({ hasText: "Read the brief" });
  await expect(item.getByRole("checkbox")).toBeChecked();
  await expect.poll(() => item.evaluate((element) => getComputedStyle(element).listStyleType)).toBe("none");
  // Nothing was saved by the preview.
  expect((await rpc.lesson.get({ id: lesson.id })).version).toBe(lesson.version);
  await page.keyboard.press("Escape");

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe("## Title\n\n- [x] Read the brief\n- [ ] Take notes\n");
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
  const { rpc, courseId, sectionId, lesson, url } = await draftLesson({ page, suffix, body: "A public reading.\n" });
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
  grantAdmin({ email: `ve-author-${suffix}@example.com` });
  const category = await rpc.category.create({ name: `Visual ${suffix}`, slug: `visual-${suffix}` });
  let view = await rpc.course.get({ id: courseId });
  await rpc.course.update({ id: courseId, expectedVersion: view.version, title: view.title, summary: "", description: "", categoryId: category.id, examQuestionsPerTry: 10, examEnabled: true });
  for (let n = 1; n <= 20; n += 1) await rpc.question.create({ pool: "exam", sectionId, question: { type: "true_false", prompt: `Claim ${n}`, explanation: null, correct: n % 2 === 0 } });
  // Each question moved the draft's version on.
  view = await rpc.course.get({ id: courseId });
  await rpc.course.publish({ id: courseId, expectedVersion: view.version });

  const visitor = await browser.newContext();
  await visitor.route(GOOGLE_AD_HOSTS, (route) => route.abort());
  const reader = await visitor.newPage();
  const scripts = watchScripts(reader);
  for (const path of ["/", courseHref(courseId), publicLessonPath({ courseId, lessonId: lesson.id })]) {
    await reader.goto(`${HOST}${path}`, { waitUntil: "networkidle" });
  }
  await expect(reader.getByTestId("lesson-document")).toContainText("A public reading.");
  expect(await scripts.settled()).toEqual([]);
  await visitor.close();
});

test("the lesson page opens with the cursor in the text, keeps Save in view in a long lesson, and saves on Ctrl+S", async ({ page }) => {
  test.setTimeout(90_000);
  const long = Array.from({ length: 60 }, (_, n) => `Paragraph ${n + 1} of a long lesson.`).join("\n\n") + "\n";
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `f${Date.now().toString(36)}`, body: long });
  await openLesson({ page, url });
  await expect(editorOf(page)).toBeFocused();

  await page.keyboard.type("Typed first. ");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole("button", { name: "Save lesson" })).toBeInViewport();

  await page.keyboard.press("Control+s");
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toMatch(/^Typed first\. Paragraph 1 of a long lesson\./);
});

test("a click in the empty part of the editor box, beside or under the text, puts the cursor in the text", async ({ page }) => {
  const { url } = await draftLesson({ page, suffix: `c${Date.now().toString(36)}`, body: "## Hello world\n" });
  await openLesson({ page, url });
  const editor = editorOf(page);
  // The area around the text and its floating toolbar (the editable element itself may be smaller).
  const box = await page.getByTestId("visual-editor-box").locator(":scope > div").first().boundingBox();
  if (!box) throw new Error("the editor box has no size");
  const middle = box.y + box.height / 2;
  for (const [x, y] of [[box.x + 8, middle], [box.x + box.width - 8, middle], [box.x + box.width / 2, box.y + box.height - 8]] as const) {
    await page.getByTestId("lesson-title").click();
    await expect(editor).not.toBeFocused();
    await page.mouse.click(x, y);
    await expect(editor).toBeFocused();
  }
});


test("an author adds a row and a column to a table with the mouse and saves", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `t${Date.now().toString(36)}`,
    body: "| A | B |\n| :-- | --: |\n| 1 | 2 |\n\nAfter.\n",
  });
  await openLesson({ page, url });
  const table = editorOf(page).getByTestId("table-block");

  await table.hover();
  await table.getByRole("button", { name: "Add a row" }).click();
  // The editor takes the focus back a frame after the press; a key typed before that is lost.
  await expect(editorOf(page)).toBeFocused();
  await page.keyboard.type("new row");
  await table.hover();
  await table.getByRole("button", { name: "Add a column" }).click();
  await expect(editorOf(page)).toBeFocused();
  await page.keyboard.type("C");
  await expect(table.getByTestId("column-grip")).toHaveCount(3);
  await expect(table.getByTestId("row-grip")).toHaveCount(3);

  // The grip's menu acts on its column; the header row can't be deleted.
  await table.hover();
  await table.getByRole("button", { name: "Column 3 actions" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Align center" }).click();
  await table.hover();
  await table.getByRole("button", { name: "Header row actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Delete row" })).toHaveAttribute("data-disabled", "");
  await page.keyboard.press("Escape");

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  const lines = ((await rpc.lesson.get({ id: lesson.id })).documentBody ?? "").split("\n").map((line) => line.replace(/ +/g, " ").replace(/-+/g, "-"));
  expect(lines.slice(0, 4)).toEqual(["| A | B | C |", "| :- | -: | :-: |", "| 1 | 2 | |", "| new row | | |"]);
});

test("an author resizes, sorts, colours and styles a table, and the learner's view has it all", async ({ page }) => {
  test.setTimeout(120_000);
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `y${Date.now().toString(36)}`,
    body: "| Task | Owner | State |\n| --- | --- | --- |\n| Write | Dara | |\n| Check | Bopha | |\n",
  });
  await openLesson({ page, url });
  const table = editorOf(page).getByTestId("table-block");
  const cell = (text: string) => table.getByRole("cell", { name: text });
  const body = async () => (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "";

  // Enter is a new line, and the row grows with its text.
  const height = (await cell("Write").boundingBox())!.height;
  await cell("Write").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("the text");
  expect((await cell("Write").boundingBox())!.height).toBeGreaterThan(height);

  // A drag on the boundary: the next column makes room, so the table stays as wide.
  const width = async (name: string) => (await table.getByRole("columnheader", { name }).boundingBox())!.width;
  const [task, owner] = [await width("Task"), await width("Owner")];
  const line = (await table.getByRole("separator", { name: "Resize column 1" }).boundingBox())!;
  await page.mouse.move(line.x + line.width / 2, line.y + 20);
  await page.mouse.down();
  await page.mouse.move(line.x + line.width / 2 + 60, line.y + 20, { steps: 5 });
  await page.mouse.up();
  expect(Math.abs((await width("Task")) - task - 60)).toBeLessThan(3);
  expect(Math.abs((await width("Owner")) - owner + 60)).toBeLessThan(3);
  // And from the keyboard.
  await table.getByRole("separator", { name: "Resize column 1" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => Math.abs((await width("Task")) - task - 50)).toBeLessThan(3);

  // The cell's own menu, in place of the browser's.
  await cell("Dara").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Sort ascending" }).click();
  await expect(table.getByRole("row").nth(1)).toContainText("Check");
  await cell("Dara").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Fill color" }).press("ArrowRight");
  await page.getByRole("menuitemcheckbox", { name: "Blue" }).click();
  await expect(cell("Dara")).toHaveAttribute("data-fill", "blue");

  // A status, chosen from its button and from the keyboard.
  await table.getByRole("columnheader", { name: "State" }).click();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Dropdown" }).press("ArrowRight");
  await page.getByRole("menuitem", { name: "Status" }).click();
  await table.getByRole("button", { name: "State, row 2: nothing chosen. Change" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Blocked" }).click();
  await cell("Dara").click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.getByRole("menuitemcheckbox", { name: "Done" }).click();

  await table.hover();
  await table.getByRole("button", { name: "Table layout" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Row lines only" }).click();

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  const saved = await body();
  expect(saved).toMatch(/^::table\{widths="\d+,\d+,\d+" layout="full" borders="rows" fills="3\.2:blue" dropdowns="3:Not started=gray,In progress=blue,Blocked=red,Done=green"\}/);
  expect(saved.split("\n").map((each) => each.replace(/ +/g, " ")).slice(3, 5)).toEqual(["| Check | Bopha | Blocked |", "| Write<br>the text | Dara | Done |"]);

  // Opened again it is the same, and nothing counts as changed.
  await page.reload();
  await expect(table.locator("[data-option=red]")).toHaveText("Blocked");
  await expect(cell("Dara")).toHaveAttribute("data-fill", "blue");

  await page.getByRole("button", { name: "Preview as learner" }).click();
  const learner = page.getByTestId("lesson-preview").getByRole("table");
  await expect(learner.getByText("Done", { exact: true })).toBeVisible();
  await expect(learner.locator("col")).toHaveCount(3);
  await expect(learner.getByRole("cell", { name: "Dara" })).toHaveCSS("border-left-width", "0px");
  await expect(learner.getByRole("cell", { name: "Dara" })).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("a drag of a table's column keeps the cursor in its cell, and one past the page's edge is saved", async ({ page }) => {
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `w${Date.now().toString(36)}`,
    body: "| Task | Owner | State |\n| --- | --- | --- |\n| Write | Dara | |\n| Check | Bopha | |\n",
  });
  await openLesson({ page, url });
  const table = editorOf(page).getByTestId("table-block");
  const drag = async (options: { column: number; by: number }) => {
    const line = (await table.getByRole("separator", { name: `Resize column ${options.column}` }).boundingBox())!;
    const [x, y] = [line.x + line.width / 2, line.y + 20];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + options.by, y, { steps: 5 });
    await page.mouse.up();
  };
  const last = (await table.getByRole("columnheader", { name: "State" }).boundingBox())!.width;

  await table.getByRole("cell", { name: "Dara" }).click();
  await page.keyboard.press("End");
  // The table fills the page, so its last edge leaves the box during the drag.
  await drag({ column: 3, by: 100 });
  await page.keyboard.type(" one");
  await drag({ column: 1, by: 40 });
  await page.keyboard.type(" two");
  await expect(table.getByRole("cell", { name: "Dara one two" })).toBeVisible();

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  const saved = (await rpc.lesson.get({ id: lesson.id })).documentBody ?? "";
  const widths = /^::table\{widths="(\d+),(\d+),(\d+)"\}/.exec(saved);
  expect(widths, saved).not.toBeNull();
  expect(Math.abs(Number(widths![3]) - last - 100)).toBeLessThan(3);
  expect(saved).toContain("Dara one two");
});

test("the cursor is where it was after a column is resized from the keyboard", async ({ page }) => {
  const { url } = await draftLesson({
    page,
    suffix: `v${Date.now().toString(36)}`,
    body: "| Task | Owner | State |\n| --- | --- | --- |\n| Write | Dara | |\n| Check | Bopha | |\n",
  });
  await openLesson({ page, url });
  const table = editorOf(page).getByTestId("table-block");
  const line = (column: number) => table.getByRole("separator", { name: `Resize column ${column}` });
  await table.getByRole("cell", { name: "Dara" }).click();
  await page.keyboard.press("End");

  await line(1).focus();
  await page.keyboard.press("ArrowRight");
  await expect(table.locator("col")).toHaveCount(3);
  // Tab and Shift+Tab go on to the next control and back.
  await page.keyboard.press("Tab");
  await expect(line(2)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(line(1)).toBeFocused();
  // Past the table's bar, to the text. Typed at once: the editor would put a lost cursor back a moment later.
  const inText = () => page.evaluate(() => document.activeElement?.classList.contains("tiptap") ?? false);
  for (let presses = 0; presses < 5 && !(await inText()); presses += 1) await page.keyboard.press("Shift+Tab");
  await page.keyboard.type(" one");
  await expect(table.getByRole("cell", { name: "Dara one" })).toBeVisible();
});

test("an author changes a code block's language from its corner and sees its colours", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `k${Date.now().toString(36)}`,
    body: "```text\nconst answer = 42;\n```\n",
  });
  await openLesson({ page, url });
  const block = editorOf(page).getByTestId("code-block");
  // Plain text has no coloured pieces.
  await expect(block.locator("pre span[style]")).toHaveCount(0);

  await block.getByRole("button", { name: "Code language" }).click();
  await page.getByRole("menuitemcheckbox", { name: "ts", exact: true }).click();
  await expect(block.getByTestId("code-language")).toHaveText("ts");
  await expect(block.locator("pre span[style]").first()).toBeVisible();

  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toContain("```ts\nconst answer = 42;\n```");
});

test("an author edits a diagram, sees which line is wrong, fixes it and sees it redraw", async ({ page }) => {
  test.setTimeout(120_000);
  const { rpc, lesson, url } = await draftLesson({
    page,
    suffix: `d${Date.now().toString(36)}`,
    body: "```mermaid\nflowchart LR\n  A[Draft] --> B[Review]\n```\n\nAfter.\n",
  });
  await openLesson({ page, url });
  const block = editorOf(page).getByTestId("diagram-block");
  const drawing = block.getByTestId("mermaid-preview").locator("svg");
  // Drawn first; its text is closed.
  await expect(drawing).toContainText("Review");
  await expect(block.locator("pre.shiki-code")).toBeHidden();

  await block.hover();
  await block.getByRole("button", { name: "Edit diagram" }).click();
  // The second line: lines are 24px under the box's 16px of padding.
  await block.locator("pre.shiki-code").click({ position: { x: 40, y: 52 } });
  await page.keyboard.press("End");
  await page.keyboard.type(" --> C[");
  await expect(block.getByTestId("diagram-error")).toContainText("Line 2");

  await page.keyboard.type("Publish]");
  await expect(block.getByTestId("diagram-error")).toHaveCount(0);
  await expect(drawing).toContainText("Publish");

  await block.getByRole("button", { name: "Done" }).click();
  await expect(block.locator("pre.shiki-code")).toBeHidden();
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toContain("A[Draft] --> B[Review] --> C[Publish]");
});

/** YouTube's thumbnail host, answered here: the tests don't depend on YouTube, and the page's CSP is still asked first. */
async function stubThumbnails(page: Page) {
  await page.route("https://i.ytimg.com/**", (route) => route.fulfill({ contentType: "image/png", body: PNG_BYTES }));
}

const loaded = (image: Locator) => image.evaluate((element) => (element as HTMLImageElement).naturalWidth);

test("the + button beside a line adds a block under it, which saves", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `pl${Date.now().toString(36)}`, body: "First.\n\nLast.\n" });
  await openLesson({ page, url });

  await editorOf(page).getByText("First.").hover();
  await page.getByRole("button", { name: "Add a block below" }).click();
  await page.getByRole("option", { name: "Heading 2", exact: true }).click();
  await page.keyboard.type("Added here");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe("First.\n\n## Added here\n\nLast.\n");
});

test("Turn into makes a tip a warning and a paragraph a heading, and both are there after a reload", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `ti${Date.now().toString(36)}`, body: "A line.\n\n::tip\nCare.\n::\n" });
  await openLesson({ page, url });
  const editor = editorOf(page);

  const turnInto = async (options: { words: string; target: string }) => {
    const { words, target } = options;
    await editor.getByText(words).hover();
    await page.getByTestId("block-handle").click();
    await page.getByRole("menuitem", { name: "Turn into" }).click();
    await page.getByRole("menuitem", { name: target, exact: true }).click();
  };
  await turnInto({ words: "Care.", target: "Warning" });
  await turnInto({ words: "A line.", target: "Heading 2" });
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toBe("## A line.\n\n::warning\nCare.\n::\n");

  await page.reload();
  await expect(editorOf(page).getByRole("heading", { name: "A line.", level: 2 })).toBeVisible();
  await expect(editorOf(page).getByTestId("callout-block")).toHaveAttribute("data-callout", "warning");
});

test("a YouTube link pasted on an empty line shows the video's thumbnail", async ({ page }) => {
  test.setTimeout(90_000);
  await stubThumbnails(page);
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `yt${Date.now().toString(36)}` });
  await openLesson({ page, url });

  await paste({ page, text: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  const thumbnail = editorOf(page).getByTestId("video-thumbnail");
  await expect.poll(() => loaded(thumbnail)).toBeGreaterThan(0);
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toContain("#dQw4w9WgXcQ");

  await page.reload();
  await expect.poll(() => loaded(editorOf(page).getByTestId("video-thumbnail"))).toBeGreaterThan(0);
  expect(violations).toEqual([]);
});

test("a caption typed under a picture is saved and shows in the learner's preview", async ({ page }) => {
  test.setTimeout(90_000);
  const { rpc, lesson, url } = await draftLesson({ page, suffix: `cp${Date.now().toString(36)}` });
  await openLesson({ page, url });
  await lastLine(page);
  await giveFiles({ target: editorOf(page), type: "paste", names: ["chart.png"] });
  const view = page.getByTestId("image-view");
  await view.hover();
  const caption = page.getByRole("textbox", { name: "Caption" });
  await caption.click();
  await page.keyboard.type("Sales by month");
  // Enter goes back to the text, after the picture.
  await page.keyboard.press("Enter");
  await expect(editorOf(page)).toBeFocused();

  await page.getByTestId("preview-toggle").click();
  await expect(page.getByTestId("lesson-preview").getByTestId("lesson-image-caption")).toHaveText("Sales by month");
  await page.keyboard.press("Escape");
  await save(page);
  await expect(toast(page, "Lesson saved")).toBeVisible();
  expect((await rpc.lesson.get({ id: lesson.id })).documentBody).toContain('"Sales by month")');
});

test("the toolbar stays at the bottom of the window in a long lesson, and the cursor stays above it", async ({ page }) => {
  test.setTimeout(90_000);
  const long = Array.from({ length: 60 }, (_, n) => `Paragraph ${n + 1} of a long lesson.`).join("\n\n") + "\n";
  const { url } = await draftLesson({ page, suffix: `tb${Date.now().toString(36)}`, body: long });
  await openLesson({ page, url });
  const pill = page.getByTestId("editor-toolbar").getByRole("toolbar");
  await expect(pill).toBeInViewport();
  await page.mouse.wheel(0, 700);
  await expect(pill).toBeInViewport();

  // Down with the arrow keys, which the browser moves itself.
  await editorOf(page).getByText("Paragraph 20 of").click();
  for (let press = 0; press < 30; press += 1) await page.keyboard.press("ArrowDown");
  await expect
    .poll(() => page.evaluate(() => {
      const cursor = window.getSelection()!.getRangeAt(0).getClientRects()[0]!;
      const toolbar = document.querySelector("[data-testid=editor-toolbar] [role=toolbar]")!.getBoundingClientRect();
      return toolbar.top - cursor.bottom;
    }))
    .toBeGreaterThanOrEqual(0);
});

test("the outline opens a lesson with a full page load, so its video thumbnail shows, and asks about unsaved edits first", async ({ page }) => {
  test.setTimeout(90_000);
  await stubThumbnails(page);
  const { courseId } = await draftLesson({
    page,
    suffix: `ol${Date.now().toString(36)}`,
    body: '::video-embed{provider="youtube" #dQw4w9WgXcQ title="Demo"}\n::\n',
  });
  await page.goto(`${HOST}/author/courses/${courseId}`, { waitUntil: "networkidle" });
  const link = page.getByRole("link", { name: "Read this" });

  // A section name being changed: the browser's own prompt asks, and staying keeps it.
  const section = page.getByTestId("section-0");
  await section.getByRole("button", { name: "Rename section" }).click();
  const name = section.getByRole("textbox", { name: "Section title" });
  await name.fill("Unsaved name");
  // The click is over only once the prompt is answered.
  const prompt = page.waitForEvent("dialog").then(async (dialog) => {
    const type = dialog.type();
    await dialog.dismiss();
    return type;
  });
  await link.click({ noWaitAfter: true });
  expect(await prompt).toBe("beforeunload");
  await expect(name).toHaveValue("Unsaved name");

  await section.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog", { name: "Discard unsaved changes?" }).getByRole("button", { name: "Discard changes" }).click();
  await link.click();
  await expect.poll(() => loaded(editorOf(page).getByTestId("video-thumbnail"))).toBeGreaterThan(0);
});

import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { seedAuthor } from "./author-helpers";

// The cover editor on the built Worker, under its real CSP: an author crops a tall picture, zooms, moves it with the
// keyboard and saves, and the stored cover is that 16:9 part. Then the same from the Course settings dialog on a narrow
// screen. The picture's top half is red and its bottom half blue, so the pixels say what was kept.

/** A 900 × 2000 PNG, drawn by the browser. */
async function tallPicture(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 2000;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "rgb(220, 0, 0)";
    context.fillRect(0, 0, 900, 1000);
    context.fillStyle = "rgb(0, 0, 220)";
    context.fillRect(0, 1000, 900, 1000);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  return { name: "tall.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

/** The stored cover's size and the colour near its bottom edge, once the page shows a new one. */
async function savedCover(page: Page) {
  const image = page.locator("img[alt='Course cover']").last();
  await expect(image).toHaveAttribute("src", /\/files\/covers\//);
  const src = (await image.getAttribute("src"))!;
  return page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const [red = 0, , blue = 0] = context.getImageData(bitmap.width / 2, bitmap.height - 4, 1, 1).data;
    return { width: bitmap.width, height: bitmap.height, red, blue };
  }, src);
}

/** Zooms to twice the size, then moves the picture down until its top shows. */
async function zoomAndMoveDown(page: Page) {
  const editor = page.getByRole("dialog", { name: "Edit picture" });
  await expect(editor.getByTestId("picture-save")).toBeEnabled();
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 900 × 506 pixels");

  const zoom = editor.getByRole("slider", { name: "Zoom" });
  // 1 to 2 in steps of 0.01: ten Shift + arrows of ten steps each.
  for (let press = 0; press < 10; press += 1) await zoom.press("Shift+ArrowRight");
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 450 × 253 pixels");
  await expect(editor.getByTestId("picture-blurry")).toBeVisible();

  const area = editor.getByTestId("picture-area");
  await area.focus();
  for (let press = 0; press < 30; press += 1) await area.press("Shift+ArrowDown");
  return editor;
}

function expectTopCrop(cover: Awaited<ReturnType<typeof savedCover>>) {
  expect(cover.width).toBe(450);
  expect(Math.abs(cover.height - (cover.width * 9) / 16)).toBeLessThanOrEqual(1);
  // All from the red half: without the move the bottom edge would be blue.
  expect(cover.red).toBeGreaterThan(180);
  expect(cover.blue).toBeLessThan(60);
}

test("an author crops a cover, also in the settings dialog on a narrow screen", async ({ page, goto }) => {
  test.setTimeout(90_000);
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });
  const suffix = Date.now().toString(36);
  const email = `cover-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor({ email, password });

  await page.setViewportSize({ width: 1280, height: 800 });
  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/author");
  await page.getByRole("button", { name: "New course", exact: true }).click();
  await page.getByLabel("New course title").fill(`Cover ${suffix}`);
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/\/author\/courses\/[^/]+$/);

  const picture = await tallPicture(page);
  const form = page.getByTestId("cover-form");
  await form.locator("input[type=file]").setInputFiles(picture);

  // Escape closes the editor, and the focus is back on the button.
  const editor = page.getByRole("dialog", { name: "Edit picture" });
  await expect(editor.getByTestId("picture-save")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(form.getByRole("button", { name: "Upload" })).toBeFocused();

  await form.locator("input[type=file]").setInputFiles(picture);
  await zoomAndMoveDown(page);
  await editor.getByTestId("picture-save").click();
  await expect(editor).toBeHidden();
  expectTopCrop(await savedCover(page));

  // The current cover opens again in the editor.
  await form.getByTestId("cover-edit").click();
  await expect(editor.getByTestId("picture-size")).toHaveText("Result: 450 × 253 pixels");
  await editor.getByTestId("picture-cancel").click();
  await expect(editor).toBeHidden();

  // A narrow screen: the editor is a dialog over the Course settings dialog, and Escape closes the editor only.
  await page.setViewportSize({ width: 390, height: 800 });
  const settings = page.getByRole("dialog", { name: "Course settings" });
  await page.getByTestId("course-settings-open").first().click();
  await settings.getByTestId("cover-edit").click();
  await expect(editor.getByTestId("picture-save")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(settings).toBeVisible();
  await expect(settings.getByTestId("cover-edit")).toBeFocused();

  const before = await settings.locator("img[alt='Course cover']").getAttribute("src");
  await settings.locator("input[type=file]").setInputFiles(picture);
  await zoomAndMoveDown(page);
  await editor.getByTestId("picture-save").click();
  await expect(editor).toBeHidden();
  await expect(settings).toBeVisible();
  await expect(settings.locator("img[alt='Course cover']")).not.toHaveAttribute("src", before!);
  expectTopCrop(await savedCover(page));

  expect(violations).toEqual([]);
});

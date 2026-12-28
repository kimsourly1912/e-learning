import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

// The list of lessons is in a dialog that the lesson bar opens (decision 0089). While it is open the page behind it
// can't be used, so a test closes it, or follows one of its links, before it goes on.

/** Opens the list of lessons and returns it. */
export async function openLessonList(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Lessons" });
  // The button works once the page runs, so a click before that is tried again.
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByTestId("open-lessons").click({ timeout: 2_000 });
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  return dialog;
}

export async function closeLessonList(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Lessons" })).toHaveCount(0);
}

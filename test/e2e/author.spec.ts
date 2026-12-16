import { expect, test } from "./fixtures";
import { seedAuthor } from "./author-helpers";

// M4's "done when" on the built Worker: build a draft course with two sections, a video lesson and a document
// lesson with a PDF, reorder, then save from an older tab and get a clear conflict message that keeps what was typed.

const PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");

test("an author builds a draft course and a stale tab gets a clear conflict", async ({ page, goto, context }) => {
  test.setTimeout(90_000);
  const suffix = Date.now().toString(36);
  const email = `author-${suffix}@example.com`;
  const password = "author password long enough";
  await seedAuthor(email, password);

  await goto("/sign-in?returnTo=/author", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/author");

  // The sub-bar under the header: Courses is the current tab here, and Stats leads to the stats page.
  await expect(page.getByTestId("author-tab-courses")).toHaveAttribute("aria-current", "page");
  await page.getByTestId("author-tab-stats").click();
  await page.waitForURL("**/author/stats");
  await expect(page.getByTestId("author-tab-stats")).toHaveAttribute("aria-current", "page");
  await page.getByTestId("author-tab-courses").click();
  await page.waitForURL("**/author");

  await page.getByLabel("New course title").fill(`Course ${suffix}`);
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/\/author\/courses\/[^/]+$/);
  const courseUrl = page.url();

  for (const title of ["First section", "Second section"]) {
    await page.getByLabel("New section").fill(title);
    await page.getByRole("button", { name: "Add section" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  }

  const first = page.getByTestId("section-0");
  await first.getByRole("button", { name: "Add lesson" }).click();
  await first.getByLabel("Title").fill("Intro video");
  await first.getByLabel("YouTube or Vimeo link").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await first.getByRole("button", { name: "Add lesson" }).click();
  await expect(first.getByRole("link", { name: "Intro video" })).toBeVisible();

  await first.getByRole("button", { name: "Add lesson" }).click();
  // An empty submit shows the title message; picking another type clears it (other type, other rules).
  await first.getByRole("button", { name: "Add lesson" }).click();
  await expect(first.getByText("Enter a title")).toBeVisible();
  // The type is a row of cards: click the card's label, as a person would (the radio itself is visually hidden).
  await first.getByText("Document", { exact: true }).click();
  await expect(first.getByRole("radio", { name: "Document" })).toBeChecked();
  await expect(first.getByText("Enter a title")).toHaveCount(0);
  await first.getByLabel("Title").fill("Reading");
  await first.getByRole("button", { name: "Add lesson" }).click();
  await first.getByRole("link", { name: "Reading" }).click();

  await page.waitForURL(/\/lessons\//);
  await page.locator('input[type="file"][accept*="pdf"]').setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: PDF_BYTES });
  await expect(page.getByRole("button", { name: "Replace PDF" })).toBeVisible();

  await goto(courseUrl, { waitUntil: "hydration" });
  await expect(page.getByTestId("section-0").getByText("PDF", { exact: true })).toBeVisible();

  // Reorder: lessons inside the first section, then the sections.
  await page.getByTestId("section-0").getByRole("button", { name: "Move lesson up" }).nth(1).click();
  await expect(page.getByTestId("section-0").getByRole("link").first()).toHaveText("Reading");
  await page.getByTestId("section-0").getByRole("button", { name: "Move section down" }).click();
  await expect(page.getByTestId("section-0").getByRole("heading")).toHaveText("1. Second section");

  // An older tab: open it now, save from the newer one, then save from the older one.
  const older = await context.newPage();
  // The open tab is in the address, so a link can open the details directly.
  await older.goto(`${courseUrl}?tab=details`);
  await expect(older.getByLabel("Title")).toHaveValue(`Course ${suffix}`);

  await page.getByRole("tab", { name: "Details" }).click();
  await expect(page).toHaveURL(/[?&]tab=details/);
  await page.getByLabel("Title").fill(`Course ${suffix} renamed`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Course ${suffix} renamed`);

  await older.getByLabel("Summary").fill("Written in the older tab");
  await older.getByRole("button", { name: "Save changes" }).click();
  await expect(older.getByRole("region", { name: /Notifications/ }).getByText("This changed in another tab or window.")).toBeVisible();
  await expect(older.getByRole("heading", { level: 1 })).toHaveText(`Course ${suffix} renamed`);
  // What was typed in the older tab is kept until the author chooses to load the latest version.
  await expect(older.getByLabel("Summary")).toHaveValue("Written in the older tab");
  await older.getByTestId("version-conflict").getByRole("button", { name: "Load the latest version" }).click();
  await expect(older.getByLabel("Summary")).toHaveValue("");
  await expect(older.getByLabel("Title")).toHaveValue(`Course ${suffix} renamed`);
  await expect(older.getByTestId("version-conflict")).toHaveCount(0);
});

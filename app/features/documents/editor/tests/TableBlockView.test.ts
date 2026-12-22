import { flushPromises } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { documentToMarkdown } from "~/features/documents/editor/open-document";
import { mountEditor, textAt } from "./mount-editor";

// The table's grips, + buttons and menus (M24, decision 0064). The commands' own rules are in
// test/unit/visual-editor/table-commands.test.ts.

const TABLE = "| A   | B   |\n| --- | --- |\n| 1   | 2   |\n\nAfter.\n";

let page: Awaited<ReturnType<typeof mountEditor>> | undefined;
afterEach(() => {
  vi.unstubAllGlobals();
  page?.wrapper.unmount();
  page = undefined;
  document.body.innerHTML = "";
});

const all = (testid: string) => [...document.body.querySelectorAll<HTMLElement>(`[data-testid=${testid}]`)];
const menuItems = () => [...document.body.querySelectorAll<HTMLElement>("[role^=menuitem]")];
const item = (label: string) => menuItems().find((each) => each.textContent?.trim() === label)!;

async function openMenu(trigger: HTMLElement) {
  // A menu that has just closed lets go of the page a moment later.
  await new Promise((resolve) => setTimeout(resolve, 50));
  trigger.click();
  await vi.waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
}

async function markdown() {
  const result = await documentToMarkdown({ doc: page!.editor.getJSON() });
  if (!result.ok) throw new Error(result.problems.join("; "));
  return result.markdown.split("\n").filter(Boolean).map((line) => line.replace(/ +/g, " ").replace(/-+/g, "-"));
}

describe("the table", () => {
  it("has a grip on every column and row, which follow the table", async () => {
    page = await mountEditor(TABLE);
    expect(all("column-grip").map((grip) => grip.getAttribute("aria-label"))).toEqual(["Column 1 actions", "Column 2 actions"]);
    expect(all("row-grip").map((grip) => grip.getAttribute("aria-label"))).toEqual(["Header row actions", "Row 2 actions"]);
    all("add-column")[0]!.click();
    all("add-row")[0]!.click();
    await flushPromises();
    expect(all("column-grip")).toHaveLength(3);
    expect(all("row-grip")).toHaveLength(3);
    expect(await markdown()).toEqual(["| A | B | |", "| - | - | - |", "| 1 | 2 | |", "| | | |", "After."]);
  });

  it("puts the cursor in what a + button added", async () => {
    page = await mountEditor(TABLE);
    all("add-row")[0]!.click();
    await flushPromises();
    page.editor.commands.insertContent("new");
    expect((await markdown())[3]).toBe("| new | |");
  });

  it("acts on the grip's column", async () => {
    page = await mountEditor(TABLE);
    await openMenu(all("column-grip")[1]!);
    item("Align right").click();
    await flushPromises();
    expect((await markdown())[1]).toBe("| - | -: |");
    await openMenu(all("column-grip")[0]!);
    item("Delete column").click();
    await flushPromises();
    expect(await markdown()).toEqual(["| B |", "| -: |", "| 2 |", "After."]);
  });

  it("disables what the header row can't do", async () => {
    page = await mountEditor(TABLE);
    await openMenu(all("row-grip")[0]!);
    for (const label of ["Insert a row above", "Delete row"]) expect(item(label).hasAttribute("data-disabled"), label).toBe(true);
    expect(item("Insert a row below").hasAttribute("data-disabled")).toBe(false);
  });

  it("opens the actions for the cell with the cursor from the keyboard", async () => {
    page = await mountEditor(TABLE);
    const shiftF10 = () => page!.editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
    // Outside a table the key is left alone.
    page.editor.commands.setTextSelection(textAt({ editor: page.editor, words: "After" }));
    await flushPromises();
    expect(shiftF10()).toBe(true);
    page.editor.commands.setTextSelection(textAt({ editor: page.editor, words: "2" }));
    await flushPromises();
    expect(shiftF10()).toBe(false);
    await vi.waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
    item("Align center").click();
    await flushPromises();
    expect((await markdown())[1]).toBe("| - | :-: |");
  });

  it("gives the focus back to the text when a menu closes", async () => {
    page = await mountEditor(TABLE);
    await openMenu(all("row-grip")[1]!);
    expect(document.activeElement?.getAttribute("role")).toBe("menu");
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.activeElement).toBe(page!.editor.view.dom));
    expect(menuItems()).toHaveLength(0);
  });

  // A menu that has closed gives the focus back after the next one has opened, which must not close that one. A click with
  // no pointerdown (a screen reader's) does it every time; with a mouse it takes a click while the old menu fades out.
  it("keeps a menu open that was opened while another one closes", async () => {
    page = await mountEditor(TABLE);
    await openMenu(all("column-grip")[1]!);
    const closed = new Promise((resolve) => document.addEventListener("focusScope.autoFocusOnUnmount", resolve, { capture: true, once: true }));
    all("row-grip")[0]!.click();
    await closed;
    // Time for the focus to move, and for the menu to close if it would.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(all("row-grip")[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(item("Delete row")).toBeDefined();
    expect(all("column-grip")[1]!.getAttribute("aria-expanded")).toBe("false");
  });

  // The menu whose item was chosen says "closed" twice: at once, and when the focus moves to the menu that opened next.
  it("keeps a menu open when the last one says again that it closed", async () => {
    page = await mountEditor(TABLE);
    await openMenu(all("column-grip")[1]!);
    // TipTap's focus() waits for a frame. Without frames, the late event is all that could close the menu.
    vi.stubGlobal("requestAnimationFrame", () => 0);
    item("Align center").click();
    all("row-grip")[0]!.click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(all("row-grip")[0]!.getAttribute("aria-expanded")).toBe("true");
  });

  it("goes with its last body row", async () => {
    page = await mountEditor(TABLE);
    await openMenu(all("row-grip")[1]!);
    item("Delete row").click();
    await flushPromises();
    expect(all("table-block")).toHaveLength(0);
    expect(await markdown()).toEqual(["After."]);
  });
});

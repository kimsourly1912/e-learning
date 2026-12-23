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
    // The cell's menu has everything the pointer can do.
    for (const label of ["Insert a row below", "Insert a column right", "Move", "Sort ascending", "Alignment", "Fill color", "Column width", "Dropdown", "Table layout", "Delete row"]) expect(item(label), label).toBeDefined();
    item("Insert a column right").click();
    await flushPromises();
    expect((await markdown())[0]).toBe("| A | B | |");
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

  it("opens the cell's menu with a right-click, and leaves the browser's with Shift or a long press", async () => {
    page = await mountEditor(TABLE);
    const cell = document.body.querySelectorAll("td")[1]!;
    const rightClick = (init: MouseEventInit & { pointerType?: string }) => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...init });
      if (init.pointerType) Object.defineProperty(event, "pointerType", { value: init.pointerType });
      return cell.dispatchEvent(event);
    };
    expect(rightClick({ shiftKey: true })).toBe(true);
    expect(rightClick({ pointerType: "touch" })).toBe(true);
    expect(menuItems()).toHaveLength(0);
    expect(rightClick({})).toBe(false);
    await vi.waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
    item("Delete column").click();
    await flushPromises();
    expect(await markdown()).toEqual(["| A |", "| - |", "| 1 |", "After."]);
  });

  it("keeps a press on a button's icon from the editor, and leaves a press on a cell to it", async () => {
    page = await mountEditor(TABLE);
    const pressed = vi.fn();
    page.editor.view.dom.addEventListener("mousedown", pressed);
    const press = (target: Element) => target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    for (const testid of ["table-look", "table-actions", "column-grip", "row-grip", "add-row"]) press(all(testid)[0]!.firstElementChild!);
    expect(pressed).not.toHaveBeenCalled();
    press(page.editor.view.dom.querySelector("td")!);
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("sets the borders and the layout from its own menu", async () => {
    page = await mountEditor(TABLE);
    await openMenu(all("table-look")[0]!);
    expect(item("Full page width").getAttribute("aria-checked")).toBe("true");
    item("Row lines only").click();
    await flushPromises();
    expect(document.body.querySelector("table")!.dataset.borders).toBe("rows");
    await openMenu(all("table-look")[0]!);
    item("Fit to text").click();
    await flushPromises();
    expect((await markdown())[0]).toBe('::table{layout="fit" borders="rows"}');
    expect(document.body.querySelector("table")!.className).toContain("w-auto");
    page.editor.commands.undo();
    expect((await markdown())[0]).toBe('::table{borders="rows"}');
  });

  it("resizes a column with a drag, in one step to undo, and with the arrow keys", async () => {
    page = await mountEditor('::table{widths="200,200"}\n| A | B |\n| - | - |\n| 1 | 2 |\n::\n');
    const line = all("column-resizer")[0]!;
    expect(line.getAttribute("role")).toBe("separator");
    expect([line.getAttribute("aria-label"), line.getAttribute("aria-valuenow")]).toEqual(["Resize column 1", "200"]);
    const pointer = (type: string, clientX: number) => line.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX }));
    const before = page.editor.getJSON();
    pointer("pointerdown", 100);
    pointer("pointermove", 130);
    pointer("pointermove", 150);
    await flushPromises();
    // Shown, not yet in the document.
    expect(document.body.querySelector("col")!.style.width).toBe("250px");
    expect(page.editor.getJSON()).toEqual(before);
    pointer("pointerup", 150);
    await flushPromises();
    expect((await markdown())[0]).toBe('::table{widths="250,200"}');
    page.editor.commands.undo();
    expect((await markdown())[0]).toBe('::table{widths="200,200"}');
    line.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    await flushPromises();
    expect((await markdown())[0]).toBe('::table{widths="190,200"}');
    // Escape puts a drag back. It goes to what has the focus: the line during the drag, the text again after it.
    page.editor.view.dom.focus();
    pointer("pointerdown", 0);
    expect(document.activeElement).toBe(line);
    pointer("pointermove", 90);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(page.editor.view.dom);
    pointer("pointerup", 90);
    await flushPromises();
    expect((await markdown())[0]).toBe('::table{widths="190,200"}');
  });

  it("changes nothing when a column's edge is pressed and not moved", async () => {
    page = await mountEditor(TABLE);
    const line = all("column-resizer")[0]!;
    const before = page.editor.getJSON();
    for (const clientX of [100, 101]) {
      line.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 100 }));
      line.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX }));
      line.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX }));
      await flushPromises();
      expect(page.editor.getJSON()).toEqual(before);
    }
  });

  it("chooses a dropdown's option from its button, and edits the options", async () => {
    page = await mountEditor('::table{dropdowns="2:To do=gray,Done=green"}\n| Task | State |\n| - | - |\n| 1 | To do |\n::\n');
    const button = all("cell-options")[0]!;
    expect(button.getAttribute("aria-label")).toBe("State, row 2: To do. Change");
    expect(document.body.querySelector("[data-option=gray]")?.textContent).toBe("To do");
    await openMenu(button);
    expect(item("To do").getAttribute("aria-checked")).toBe("true");
    item("Done").click();
    await flushPromises();
    expect((await markdown())[3]).toBe("| 1 | Done |");
    await openMenu(all("cell-options")[0]!);
    item("Edit options").click();
    await vi.waitFor(() => expect(all("option-label")).toHaveLength(2));
    const input = all("option-label")[1] as HTMLInputElement;
    input.value = "Finished";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await flushPromises();
    all("options-save")[0]!.click();
    await vi.waitFor(async () => expect((await markdown())[0]).toBe('::table{dropdowns="2:To do=gray,Finished=green"}'));
    expect((await markdown())[3]).toBe("| 1 | Finished |");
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

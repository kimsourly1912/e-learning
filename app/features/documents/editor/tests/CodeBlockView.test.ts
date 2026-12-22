import { flushPromises } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import VisualEditor from "~/features/documents/editor/VisualEditor.vue";
import { checkDiagram } from "~/features/documents/editor/check-diagram";
import type { DiagramCheck } from "~/features/documents/editor/check-diagram";
import { mountEditor, textAt } from "./mount-editor";

// The code block and the diagram as the editor draws them (M24, decision 0064). The drawing itself needs a real
// browser, so Mermaid is replaced; the check is replaced to say when it answers.

vi.mock("~/features/documents/utils/load-mermaid", () => ({ loadMermaid: async () => ({ initialize: () => {}, run: async () => {} }) }));
vi.mock("~/features/documents/editor/check-diagram", () => ({ checkDiagram: vi.fn(async () => ({ ok: true })) }));

const CODE = "```ts [app.ts] {2}\nconst a = 1;\nconst b = 2;\n```\n\nAfter.\n";
const DIAGRAM = "Before.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nAfter.\n";

let page: Awaited<ReturnType<typeof mountEditor>> | undefined;
afterEach(() => {
  page?.wrapper.unmount();
  page = undefined;
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const find = (testid: string) => document.body.querySelector<HTMLElement>(`[data-testid=${testid}]`);
const shown = (element: HTMLElement | null) => element !== null && element.closest<HTMLElement>("[style*='display: none']") === null;

describe("the code block", () => {
  it("shows the file name, the language, Copy and a band on the highlighted line", async () => {
    page = await mountEditor(CODE);
    expect(find("code-filename")?.textContent?.trim()).toBe("app.ts");
    expect(find("code-language")?.textContent?.trim()).toBe("ts");
    expect(document.body.querySelectorAll("[data-testid=code-highlight]")).toHaveLength(1);
    expect(find("code-highlight")?.style.top).toBe("calc(var(--spacing) * 10)");
    const write = vi.fn(async () => {});
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(write);
    find("code-copy")!.click();
    await flushPromises();
    expect(write).toHaveBeenCalledWith("const a = 1;\nconst b = 2;");
    expect(find("code-copy")?.getAttribute("aria-label")).toBe("Copied");
    expect(document.body.querySelector("pre.shiki-code")).not.toBeNull();
  });

  it("changes its language from the menu, which changes the document only there", async () => {
    page = await mountEditor(CODE);
    find("code-language")!.click();
    await vi.waitFor(() => expect(document.body.querySelector("[role=menuitemcheckbox]")).not.toBeNull());
    const item = [...document.body.querySelectorAll<HTMLElement>("[role=menuitemcheckbox]")].find((each) => each.textContent?.trim() === "sql")!;
    item.click();
    await flushPromises();
    expect(page.editor.state.doc.firstChild!.attrs).toMatchObject({ language: "sql", filename: "app.ts", highlights: [2] });
  });

  it("shows its controls when the cursor is inside, not otherwise", async () => {
    page = await mountEditor(CODE);
    const controls = () => find("block-settings")!.parentElement!.className;
    page.editor.commands.setTextSelection(textAt({ editor: page.editor, words: "After" }));
    await flushPromises();
    expect(controls()).toContain("opacity-0");
    page.editor.commands.setTextSelection(textAt({ editor: page.editor, words: "const a" }) + 2);
    await flushPromises();
    expect(controls()).not.toContain("opacity-0 ");
    expect(controls()).toContain("opacity-100");
  });
});

describe("the diagram", () => {
  const source = () => document.body.querySelector("pre.shiki-code")!;

  it("is drawn with its text closed; Edit diagram opens it and Done closes it and leaves the block", async () => {
    page = await mountEditor(DIAGRAM);
    expect(find("mermaid-preview")).not.toBeNull();
    expect(shown(source() as HTMLElement)).toBe(false);
    find("diagram-edit")!.click();
    await flushPromises();
    expect(shown(source() as HTMLElement)).toBe(true);
    page.editor.commands.setTextSelection(textAt({ editor: page.editor, words: "flowchart" }) + 3);
    find("diagram-done")!.click();
    await flushPromises();
    expect(shown(source() as HTMLElement)).toBe(false);
    expect(page.editor.state.selection.$from.parent.textContent).toBe("After.");
  });

  it("stays closed in a lesson that starts with it: the cursor the editor opens with goes past it", async () => {
    page = await mountEditor("```mermaid\nflowchart LR\n  A --> B\n```\n\n```mermaid\nflowchart LR\n  C --> D\n```\n\nAfter.\n");
    await flushPromises();
    for (const text of document.body.querySelectorAll<HTMLElement>("pre.shiki-code")) expect(shown(text)).toBe(false);
    expect(page.editor.state.selection.$from.parent.textContent).toBe("After.");
    expect(page.editor.can().undo()).toBe(false);
  });

  it("stays closed when it is the whole lesson, which still counts as unchanged", async () => {
    page = await mountEditor("```mermaid\nflowchart LR\n  A --> B\n```\n");
    await flushPromises();
    expect(shown(source() as HTMLElement)).toBe(false);
    expect(page.editor.state.selection.$from.parent.type.name).toBe("paragraph");
    const box = page.wrapper.findComponent(VisualEditor).vm as unknown as { isDirty: () => boolean };
    expect(box.isDirty()).toBe(false);
  });

  it("leaves the opening cursor at the start of a lesson that starts with code or a table", async () => {
    for (const markdown of [CODE, "| A |\n| - |\n| 1 |\n"]) {
      page = await mountEditor(markdown);
      await flushPromises();
      expect(page.editor.state.selection.from, markdown).toBeLessThan(5);
      page.wrapper.unmount();
      document.body.innerHTML = "";
    }
    page = undefined;
  });

  it("opens its text when the cursor comes into it", async () => {
    page = await mountEditor(DIAGRAM);
    page.editor.commands.setTextSelection(textAt({ editor: page.editor, words: "flowchart" }) + 3);
    await flushPromises();
    expect(shown(source() as HTMLElement)).toBe(true);
  });

  it("opens an empty diagram with its text shown and says nothing is wrong", async () => {
    page = await mountEditor("Before.\n\n```mermaid\n```\n");
    expect(shown(source() as HTMLElement)).toBe(true);
    expect(find("diagram-done")).not.toBeNull();
    expect(find("diagram-error")).toBeNull();
  });

  it("keeps the last good drawing while a line is wrong, and shows the real text once closed", async () => {
    vi.mocked(checkDiagram).mockImplementation(async (text) => (text.includes("x") ? { ok: false, message: "Wrong." } : { ok: true }));
    page = await mountEditor(DIAGRAM);
    const drawn = () => find("mermaid-label")!.textContent!;
    find("diagram-edit")!.click();
    await flushPromises();
    page.editor.commands.insertContentAt(textAt({ editor: page.editor, words: "flowchart" }), "x");
    await vi.waitFor(() => expect(find("diagram-error")).not.toBeNull(), { timeout: 2000 });
    expect(drawn()).not.toContain("xflowchart");
    find("diagram-done")!.click();
    await flushPromises();
    expect(drawn()).toContain("xflowchart");
  });

  it("shows what is wrong, politely, and drops an answer about older text", async () => {
    const answers: ((check: DiagramCheck) => void)[] = [];
    vi.mocked(checkDiagram).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    page = await mountEditor(DIAGRAM);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    page.editor.commands.insertContentAt(textAt({ editor: page.editor, words: "flowchart" }), "x");
    // The first answer comes back after the author typed on: it is about text that is gone.
    answers[0]!({ ok: false, message: "Old news." });
    await flushPromises();
    expect(find("diagram-error")).toBeNull();
    await vi.waitFor(() => expect(answers).toHaveLength(2), { timeout: 2000 });
    answers[1]!({ ok: false, line: 1, message: "Line 1 can't be read: xflowchart LR" });
    await flushPromises();
    expect(find("diagram-error")?.textContent?.trim()).toBe("Line 1 can't be read: xflowchart LR");
    expect(find("diagram-error")?.closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
  });
});

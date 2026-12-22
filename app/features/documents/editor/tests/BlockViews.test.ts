import { flushPromises } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UEditorDragHandle } from "#components";
import { documentToMarkdown } from "~/features/documents/editor/open-document";
import { mountEditor, textAt } from "./mount-editor";

// The blocks drawn as learners see them, and the tools around them (M25, decision 0065). The commands' own rules are
// in test/unit/visual-editor.

let page: Awaited<ReturnType<typeof mountEditor>> | undefined;
afterEach(() => {
  page?.wrapper.unmount();
  page = undefined;
  document.body.innerHTML = "";
});

const all = (testid: string) => [...document.body.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`)];
const one = (testid: string) => all(testid)[0]!;
const field = (testid: string) => {
  const element = one(testid);
  return (element.matches("input, textarea") ? element : element.querySelector("input, textarea")) as HTMLInputElement;
};
const menuItems = () => [...document.body.querySelectorAll<HTMLElement>("[role^=menuitem]")];
const item = (label: string) => menuItems().find((each) => each.textContent?.trim() === label);
/** Whether the tab's content, the block around it included, is hidden. */
const hidden = (element: HTMLElement) => element.closest(".hidden") !== null;

async function type(options: { element: HTMLInputElement; value: string }) {
  const { element, value } = options;
  element.value = value;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  await flushPromises();
}

async function markdown() {
  const result = await documentToMarkdown({ doc: page!.editor.getJSON() });
  if (!result.ok) throw new Error(result.problems.join("; "));
  return result.markdown;
}

const TABS = '::tabs\n  :::tabs-item{label="One"}\n  In the first.\n  :::\n\n  :::tabs-item{label="Two"}\n  In the second.\n  :::\n::\n\nAfter.\n';

describe("tabs", () => {
  it("shows one tab at a time: the one picked on its label, or the one with the cursor", async () => {
    page = await mountEditor(TABS);
    const contents = () => all("tab-content").map(hidden);
    expect(contents()).toEqual([false, true]);
    (all("tab")[1]!.querySelector("input") as HTMLInputElement).focus();
    await flushPromises();
    expect(contents()).toEqual([true, false]);
    page.editor.commands.setTextSelection(textAt({ editor: page.editor, words: "In the first" }));
    await flushPromises();
    expect(contents()).toEqual([false, true]);
  });

  it("renames a tab on the tab, and says when its name is missing", async () => {
    page = await mountEditor(TABS);
    const label = all("tab")[0]!.querySelector("input")!;
    await type({ element: label, value: "" });
    expect(one("tab-error").textContent).toContain("Required");
    await type({ element: label, value: "First" });
    expect(all("tab-error")).toHaveLength(0);
    expect(await markdown()).toContain(':::tabs-item{label="First"}');
    // The tab keeps showing while its own label changes.
    expect(all("tab-content").map(hidden)).toEqual([false, true]);
  });

  it("adds a tab and removes the one shown, never the last", async () => {
    page = await mountEditor(TABS);
    one("add-tab").click();
    await flushPromises();
    expect(all("tab")).toHaveLength(3);
    expect(all("tab-content").map(hidden)).toEqual([true, true, false]);
    one("remove-tab").click();
    await flushPromises();
    (all("tab")[0]!.querySelector("input") as HTMLInputElement).focus();
    await flushPromises();
    one("remove-tab").click();
    await flushPromises();
    expect(await markdown()).toContain('label="Two"');
    expect(await markdown()).not.toContain('label="One"');
    expect((one("remove-tab") as HTMLButtonElement).disabled).toBe(true);
  });

  it("marks a tab with a problem, which may be hidden", async () => {
    page = await mountEditor(TABS);
    page.editor.commands.setBlockProblems([{ from: textAt({ editor: page.editor, words: "In the second" }) - 1, to: textAt({ editor: page.editor, words: "In the second" }) + 15, messages: ["Wrong."] }]);
    await flushPromises();
    expect(all("tab").map((tab) => tab.querySelector("[data-testid=tab-problem]") !== null)).toEqual([false, true]);
  });
});

describe("a code group", () => {
  const GROUP = "::code-group\n```bash [npm]\nnpm install\n```\n\n```bash [pnpm]\npnpm install\n```\n::\n";

  it("has a tab per file and shows one block, its file name not twice", async () => {
    page = await mountEditor(GROUP);
    expect(all("code-tab").map((tab) => tab.textContent?.trim())).toEqual(["npm", "pnpm"]);
    expect(all("code-block").map(hidden)).toEqual([false, true]);
    expect(all("code-filename")).toHaveLength(0);
    all("code-tab")[1]!.click();
    await flushPromises();
    expect(all("code-block").map(hidden)).toEqual([true, false]);
    one("add-code").click();
    await flushPromises();
    expect(all("code-tab")).toHaveLength(3);
    one("remove-code").click();
    await flushPromises();
    expect(all("code-tab")).toHaveLength(2);
    expect(await markdown()).toBe(GROUP);
  });
});

describe("a callout", () => {
  it("is drawn as the lesson's, and its bar makes it another kind with the same words", async () => {
    page = await mountEditor("::tip\nKeep these words.\n::\n");
    expect(one("callout-block").dataset.callout).toBe("tip");
    expect(one("callout-block").querySelector("[data-slot=icon]")).not.toBeNull();
    one("callout-kind").click();
    await vi.waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
    expect(item("Tip")!.getAttribute("aria-checked")).toBe("true");
    item("Warning")!.click();
    await flushPromises();
    expect(await markdown()).toBe("::warning\nKeep these words.\n::\n");
    expect(one("callout-block").dataset.callout).toBe("warning");
  });
});

describe("collapsible and prompt", () => {
  it("is open, with its name edited where it shows", async () => {
    page = await mountEditor('::collapsible{name="More"}\nHidden text.\n::\n');
    expect(one("collapsible-block").textContent).toContain("Hidden text.");
    await type({ element: field("collapsible-name"), value: "Details" });
    expect(await markdown()).toBe('::collapsible{name="Details"}\nHidden text.\n::\n');
  });

  it("shows the prompt's description over its text", async () => {
    page = await mountEditor('::prompt{description="What it does"}\nThe prompt.\n::\n');
    expect(one("prompt-description").textContent).toContain("What it does");
    expect(one("prompt-block").textContent).toContain("The prompt.");
    expect(one("prompt-block").querySelector("[data-testid=block-settings]")).not.toBeNull();
  });
});

describe("a video", () => {
  const video = (provider: string, id: string) => `::video-embed{provider="${provider}" #${id} title="My video"}\n::\n`;

  it("shows YouTube's thumbnail with the title under it, and the play box when it doesn't load", async () => {
    page = await mountEditor(video("youtube", "dQw4w9WgXcQ"));
    expect(one("video-thumbnail").getAttribute("src")).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    expect(one("video-title").textContent).toContain("My video");
    one("video-thumbnail").dispatchEvent(new Event("error"));
    await flushPromises();
    expect(all("video-thumbnail")).toHaveLength(0);
    expect(one("video-preview").textContent).toContain("My video");
  });

  it("shows the play box for Vimeo, and asks no other host for a picture", async () => {
    page = await mountEditor(video("vimeo", "76979871"));
    expect(all("video-thumbnail")).toHaveLength(0);
    expect(one("video-preview").textContent).toContain("My video");
  });
});

describe("a picture's caption", () => {
  const SRC = "/files/lesson-images/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png";

  it("writes the image's title, kept to one line, and Enter goes back to the text", async () => {
    page = await mountEditor(`![A chart](${SRC})\n\nAfter.\n`);
    const caption = field("image-caption");
    expect(caption.value).toBe("");
    expect(caption.getAttribute("placeholder")).toBe("Add a caption");
    expect(caption.maxLength).toBe(300);
    await type({ element: caption, value: 'Sales "up"\nthis | year' });
    const saved = await markdown();
    expect(saved).toContain('Sales \\"up\\" this | year');
    // What is saved opens again with the same caption.
    page.wrapper.unmount();
    document.body.innerHTML = "";
    page = await mountEditor(saved);
    expect(field("image-caption").value).toBe('Sales "up" this | year');
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    field("image-caption").dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    page.editor.commands.insertContent("!");
    expect(await markdown()).toContain('year")!\n');
    await type({ element: field("image-caption"), value: "" });
    expect(await markdown()).toContain(`![A chart](${SRC})`);
  });

  it("starts with a found photo's credit, and saves inside a table", async () => {
    page = await mountEditor(`| Picture |\n| --- |\n| ![x](${SRC} "Photo by A on Pexels") |\n`);
    expect(field("image-caption").value).toBe("Photo by A on Pexels");
    await type({ element: field("image-caption"), value: "A | B" });
    const saved = await markdown();
    page.wrapper.unmount();
    document.body.innerHTML = "";
    page = await mountEditor(saved);
    expect(field("image-caption").value).toBe("A | B");
  });
});

describe("beside a block", () => {
  /** The handle reports the block under the pointer; in a test there is none, so it is told. */
  async function pointAt(pos: number) {
    const handle = page!.wrapper.findComponent(UEditorDragHandle);
    handle.vm.$emit("hover", { pos, node: page!.editor.state.doc.nodeAt(pos)!.toJSON() });
    await flushPromises();
  }

  it("+ adds a line under it with the block menu open", async () => {
    // (The helper waits for a block with a view of its own: the tip.)
    page = await mountEditor("First.\n\nSecond.\n\n::tip\nT.\n::\n");
    await pointAt(0);
    const lines = page.editor.state.doc.childCount;
    one("block-add").click();
    await flushPromises();
    expect(page.editor.state.doc.child(1).textContent).toBe("/");
    expect(page.editor.state.doc.childCount).toBe(lines + 1);
    await vi.waitFor(() => expect(document.body.querySelector("[role=listbox]")).not.toBeNull());
  });

  it("the grip's menu turns it into what it can be, and offers nothing for what can't turn", async () => {
    page = await mountEditor("A line.\n\n---\n\n::tip\nT.\n::\n");
    await pointAt(0);
    one("block-handle").click();
    await vi.waitFor(() => expect(item("Turn into")).toBeDefined());
    item("Turn into")!.focus();
    item("Turn into")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(item("Heading 2")).toBeDefined());
    item("Heading 2")!.click();
    await flushPromises();
    expect(await markdown()).toBe("## A line.\n\n---\n\n::tip\nT.\n::\n");
    // The rule can't turn into anything.
    await new Promise((resolve) => setTimeout(resolve, 50));
    await pointAt(page.editor.state.doc.child(0).nodeSize);
    one("block-handle").click();
    await vi.waitFor(() => expect(item("Delete")).toBeDefined());
    expect(item("Turn into")).toBeUndefined();
  });
});

describe("the page", () => {
  it("has the toolbar floating at the bottom, with a name for every button", async () => {
    page = await mountEditor("Text.\n\n::tip\nT.\n::\n");
    const pill = one("editor-toolbar").querySelector("[role=toolbar]")!;
    expect(one("editor-toolbar").className).toContain("sticky bottom-3");
    for (const button of pill.querySelectorAll("button")) {
      expect(button.getAttribute("aria-label") ?? button.textContent?.trim()).toBeTruthy();
    }
  });
});

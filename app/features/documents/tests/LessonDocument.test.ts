import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentTree, DocumentTreeNode } from "#shared/documents";
import { LessonDocument } from "~/features/documents";

const mermaid = vi.hoisted(() => ({ initialize: vi.fn(), run: vi.fn() }));
vi.mock("mermaid", () => ({ default: mermaid }));

beforeEach(() => {
  vi.clearAllMocks();
  mermaid.run.mockResolvedValue(undefined);
});

const tree = (...nodes: DocumentTreeNode[]): DocumentTree => ({ format: 1, nodes });

/** A highlighted block, as the server builds it: code > span.line > span[style]. */
function codeBlock(options: { code: string; language?: string; filename?: string; highlighted?: boolean }): DocumentTreeNode {
  const { code, language, filename, highlighted = false } = options;
  const lines = code.split("\n").map((line, index): DocumentTreeNode => [
    "span",
    { class: highlighted && index === 0 ? "line highlight" : "line" },
    ["span", { style: "--shiki-light:#d73a49;--shiki-dark:#f97583" }, line],
  ]);
  const children: DocumentTreeNode[] = lines.flatMap((line, index) => (index === 0 ? [line] : ["\n", line]));
  return ["pre", { code, ...(language ? { language } : {}), ...(filename ? { filename } : {}) }, ["code", language ? { class: `language-${language}` } : {}, ...children]];
}

interface RenderOptions {
  document: DocumentTree;
  props?: { embeds?: boolean; authorView?: boolean };
}

async function render(options: RenderOptions) {
  const { document, props = {} } = options;
  const wrapper = await mountSuspended(LessonDocument, { props: { tree: document, ...props } });
  await flushPromises();
  return wrapper;
}

describe("LessonDocument: Markdown", () => {
  it("draws headings, text, marks, lists, a quote, a divider, a table and a link", async () => {
    const wrapper = await render({ document: tree(
      ["h2", {}, "Heading"],
      ["p", {}, "Text with ", ["strong", {}, "bold"], ", ", ["em", {}, "italic"], ", ", ["del", {}, "gone"], ", ", ["code", {}, "code()"], " and ", ["a", { href: "https://example.com/page" }, "a link"], "."],
      ["ul", {}, ["li", {}, "one"], ["li", {}, "two"]],
      ["ol", { start: "3" }, ["li", {}, "three"]],
      ["blockquote", {}, ["p", {}, "A quote"]],
      ["hr", {}],
      ["table", {}, ["thead", {}, ["tr", {}, ["th", { style: "text-align:right" }, "Head"]]], ["tbody", {}, ["tr", {}, ["td", { style: "text-align:right" }, "Cell"]]]],
    ) });
    expect(wrapper.get("h2").text()).toBe("Heading");
    expect(wrapper.get("strong").text()).toBe("bold");
    expect(wrapper.get("em").text()).toBe("italic");
    expect(wrapper.get("del").text()).toBe("gone");
    expect(wrapper.get("a").attributes("href")).toBe("https://example.com/page");
    expect(wrapper.findAll("li").map((item) => item.text())).toEqual(["one", "two", "three"]);
    expect(wrapper.get("blockquote").text()).toBe("A quote");
    expect(wrapper.find("hr").exists()).toBe(true);
    expect(wrapper.get("td").text()).toBe("Cell");
    expect(wrapper.get("td").attributes("style")).toContain("text-align");
  });

  it("draws a link in bold text bold, as it draws bold text in a link", async () => {
    const href = "https://example.com";
    const around = await render({ document: tree(["p", {}, ["strong", {}, ["a", { href }, "a"]]]) });
    expect(around.get("strong").classes()).toContain("[&_a]:font-bold");
    expect(around.get("strong a").text()).toBe("a");
    const inside = await render({ document: tree(["p", {}, ["a", { href }, ["strong", {}, "a"]]]) });
    expect(inside.get("a strong").text()).toBe("a");
  });

  it("draws a table's look, and a plain table as before", async () => {
    const rows = (cell: string) => [
      ["thead", {}, ["tr", {}, ["th", {}, "Task"], ["th", { style: "text-align:right" }, "State"]]],
      ["tbody", {}, ["tr", {}, ["td", {}, "a", ["br", {}], "b"], ["td", { style: "text-align:right" }, cell]]],
    ] as const;
    const draw = (look: Record<string, unknown>, cell = "Done") => render({ document: tree(["table", look, ...rows(cell)] as never) });

    const styled = await draw({ widths: "120,200", layout: "full", borders: "rows", fills: "1.1:red,2.1:blue", dropdowns: "2:Done=green" });
    expect(styled.findAll("col").map((col) => col.attributes("style"))).toEqual(["width: 120px;", "width: 200px;"]);
    expect(styled.get("table").classes()).toEqual(expect.arrayContaining(["w-full", "table-fixed"]));
    expect(styled.get("table").attributes()).not.toHaveProperty("fills");
    expect(styled.findAll("td")[0]!.classes()).toEqual(expect.arrayContaining(["bg-info/15", "border-x-0"]));
    expect(styled.get("th").classes()).toContain("bg-error/15");
    expect(styled.get("td span").text()).toBe("Done");
    expect(styled.get("td span").classes()).toContain("bg-success/15");
    expect(styled.findAll("td")[1]!.attributes("style")).toContain("text-align");
    expect(styled.find("td br").exists()).toBe(true);
    // The box scrolls a wide table on a narrow screen, from the keyboard too.
    expect(styled.get("table").element.parentElement!.getAttribute("tabindex")).toBe("0");

    // A value that isn't on the list draws as plain text.
    expect((await draw({ dropdowns: "2:Done=green" }, "Else")).find("td span").exists()).toBe(false);

    const plain = await draw({});
    expect(plain.find("colgroup").exists()).toBe(false);
    expect(plain.get("table").classes()).toContain("w-full");
    // The header's colour is Nuxt UI's, as in every lesson published before looks.
    expect(plain.get("table").attributes("class")).not.toMatch(/thead|_th|bg-/);
  });

  it("ignores a table look the server never writes", async () => {
    const wrapper = await render({ document: tree(["table", { widths: "1,2;position:fixed", layout: "x", borders: "constructor", fills: "1.1:url(x)", dropdowns: "1", class: "fixed" }, ["thead", {}, ["tr", {}, ["th", {}, "A"]]]] as never) });
    expect(wrapper.get("th").text()).toBe("A");
    expect(wrapper.find("col").exists()).toBe(false);
    expect(wrapper.html()).not.toMatch(/url\(|position|constructor/);
  });

  it("draws an uploaded image with its alt text, loading late", async () => {
    const wrapper = await render({ document: tree(["img", { src: "/files/lesson-images/a/b.webp", alt: "A diagram" }]) });
    const image = wrapper.get("img");
    expect(image.attributes("src")).toBe("/files/lesson-images/a/b.webp");
    expect(image.attributes("alt")).toBe("A diagram");
    expect(image.attributes("loading")).toBe("lazy");
  });

  it("draws an image at its width, and ignores a width the server never writes", async () => {
    const width = async (value: string) => (await render({
      document: tree(["img", { src: "/files/lesson-images/a/b.webp", alt: "A", width: value }]),
    })).get("img").attributes("style");
    expect(await width("60")).toBe("width: 60%;");
    expect(await width("60%;position:fixed")).toBeUndefined();
    expect(await width("500")).toBeUndefined();
  });

  it("keeps an image's place with the width and height of its address, and has none for an old address", async () => {
    const id = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
    const image = async (src: string) => (await render({ document: tree(["img", { src, alt: "A", width: "60" }]) })).get("img");
    const sized = await image(`/files/lesson-images/${id}/${id}-1600x900.webp`);
    expect([sized.attributes("width"), sized.attributes("height"), sized.attributes("style")]).toEqual(["1600", "900", "width: 60%;"]);
    // These keep the reader's side in charge: never wider than the text, the height always from the shape.
    expect(sized.classes()).toEqual(expect.arrayContaining(["h-auto", "max-w-full"]));
    const old = await image(`/files/lesson-images/${id}/${id}.webp`);
    expect([old.attributes("width"), old.attributes("height"), old.attributes("style")]).toEqual([undefined, undefined, "width: 60%;"]);
  });

  it("shows an image's title as a caption under it, once, with only inline elements inside the paragraph", async () => {
    const wrapper = await render({ document: tree(["p", {}, ["img", { src: "/files/lesson-images/a/b.webp", alt: "A river", title: " The Mekong at <b>dawn</b> ", width: "60" }]]) });
    const caption = wrapper.get("[data-testid=lesson-image-caption]");
    expect(caption.text()).toBe("The Mekong at <b>dawn</b>");
    expect(caption.classes()).toEqual(expect.arrayContaining(["text-sm", "text-muted"]));
    // A title on the picture too would be read out twice.
    expect(wrapper.get("img").attributes()).toMatchObject({ alt: "A river" });
    expect(wrapper.get("img").attributes("title")).toBeUndefined();
    // The picture and its caption share the width the author set.
    const box = wrapper.get("[data-testid=lesson-image]");
    expect(box.attributes("style")).toBe("width: 60%;");
    expect(box.element.contains(caption.element) && box.element.contains(wrapper.get("img").element)).toBe(true);
    // A browser's HTML parser ends a paragraph at a block element: it must come back whole.
    const parsed = new DOMParser().parseFromString(wrapper.get("p").html(), "text/html");
    expect([...parsed.querySelectorAll("p *")].map((element) => element.tagName)).toEqual(["SPAN", "IMG", "SPAN"]);
  });

  it.each([undefined, "", "  "])("shows no caption and keeps no space for the title %j", async (title) => {
    const props = { src: "/files/lesson-images/a/b.webp", alt: "A river", ...(title === undefined ? {} : { title }) };
    const wrapper = await render({ document: tree(["p", {}, ["img", props]]) });
    expect(wrapper.get("p").element.children).toHaveLength(1);
    expect(wrapper.get("p > img").attributes("title")).toBeUndefined();
    expect(wrapper.find("[data-testid=lesson-image-caption]").exists()).toBe(false);
  });

  it("draws task list boxes read only", async () => {
    const wrapper = await render({ document: tree(
      ["ul", { class: "contains-task-list" }, ["li", { class: "task-list-item" }, ["input", { type: "checkbox", disabled: true, checked: true }], " done"], ["li", { class: "task-list-item" }, ["input", { type: "checkbox", disabled: true, checked: false }], " open"]],
    ) });
    const boxes = wrapper.findAll("[role=checkbox], input[type=checkbox], button[role=checkbox]");
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    expect(wrapper.findAll("[aria-label=Done]").length).toBe(1);
    expect(wrapper.findAll("[aria-label='Not done']").length).toBe(1);
    expect(wrapper.html()).toMatch(/disabled/);
  });
});

describe("LessonDocument: components", () => {
  it("draws each note style with its own text", async () => {
    const wrapper = await render({ document: tree(
      ["note", {}, ["p", {}, "A note"]],
      ["tip", {}, ["p", {}, "A tip"]],
      ["warning", {}, ["p", {}, "A warning"]],
      ["caution", {}, ["p", {}, "A caution"]],
    ) });
    for (const text of ["A note", "A tip", "A warning", "A caution"]) expect(wrapper.text()).toContain(text);
  });

  it("draws tabs with their labels, and switches", async () => {
    const wrapper = await render({ document: tree(
      ["tabs", {}, ["tabs-item", { label: "npm" }, ["p", {}, "npm install"]], ["tabs-item", { label: "pnpm" }, ["p", {}, "pnpm install"]]],
    ) });
    const triggers = wrapper.findAll("[role=tab]");
    expect(triggers.map((trigger) => trigger.text())).toEqual(["npm", "pnpm"]);
    expect(wrapper.text()).toContain("npm install");
    await triggers[1]!.trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("pnpm install");
  });

  it("draws steps, a collapsible and a prompt with its text and one copy button", async () => {
    const wrapper = await render({ document: tree(
      ["steps", { level: "3" }, ["h3", {}, "Install"], ["p", {}, "Run it."]],
      ["collapsible", { name: "More detail" }, ["p", {}, "Hidden text"]],
      ["prompt", { description: "Ask the AI" }, ["p", {}, "Write a spec."]],
    ) });
    expect(wrapper.get("h3").text()).toContain("Install");
    expect(wrapper.text()).toContain("More detail");
    // The card shows its description and a Copy button; the prompt text is shown on the page too (owner decision).
    expect(wrapper.text()).toContain("Ask the AI");
    expect(wrapper.text()).toContain("Write a spec.");
    expect(wrapper.findAll("button").filter((button) => /prompt/i.test(button.text())).map((button) => button.text())).toEqual(["Copy prompt"]);
    // Copy only: no "open in" buttons for other tools.
    expect(wrapper.text()).not.toMatch(/open in|cursor|windsurf/i);
  });

  it("draws a code group with the file names as tabs", async () => {
    const wrapper = await render({ document: tree(
      ["code-group", {}, codeBlock({ code: "npm run dev", language: "bash", filename: "npm" }), codeBlock({ code: "pnpm dev", language: "bash", filename: "pnpm" })],
    ) });
    expect(wrapper.findAll("[role=tab]").map((tab) => tab.text())).toEqual(["npm", "pnpm"]);
  });
});

describe("LessonDocument: code blocks", () => {
  it("shows the filename, the tree's own token styles and a highlighted line, and copies the plain code", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const wrapper = await render({
      document: tree(codeBlock({ code: "const a = 1;\nconst b = 2;", language: "ts", filename: "app.ts", highlighted: true })),
    });
    expect(wrapper.get("[data-testid=code-filename]").text()).toBe("app.ts");
    const token = wrapper.get(".shiki-code span span");
    expect(token.attributes("style")).toMatch(/--shiki-light:\s*#d73a49/);
    expect(token.attributes("style")).toMatch(/--shiki-dark:\s*#f97583/);
    expect(wrapper.findAll(".shiki-code .line").length).toBe(2);
    expect(wrapper.findAll(".shiki-code .highlight").length).toBe(1);
    expect(wrapper.get("pre").text()).toBe("const a = 1;\nconst b = 2;");

    await wrapper.get("[data-testid=code-copy]").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith("const a = 1;\nconst b = 2;");
  });

  it("draws a block with no filename without a header", async () => {
    const wrapper = await render({ document: tree(codeBlock({ code: "plain", language: "text" })) });
    expect(wrapper.find("[data-testid=code-filename]").exists()).toBe(false);
  });
});

describe("LessonDocument: text is only text", () => {
  it("draws HTML-looking text as text, in paragraphs, code and diagrams", async () => {
    const attack = "<script>window.hacked = 1</script><img src=x onerror=alert(1)>";
    const wrapper = await render({ document: tree(["p", {}, attack], codeBlock({ code: attack, language: "text" })) });
    expect(wrapper.find("script").exists()).toBe(false);
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.text()).toContain(attack);
    expect((window as unknown as { hacked?: number }).hacked).toBeUndefined();
  });

  it("leaves out an element the page doesn't draw, with its children, and event handler props", async () => {
    const wrapper = await render({ document: tree(
      ["script", {}, "window.hacked = 2"],
      ["iframe", { src: "https://evil.example" }],
      ["style", {}, "body{display:none}"],
      ["chart", {}, "unknown component"],
      ["p", { onclick: "window.hacked = 3", class: "kept" }, "Still here"],
    ) });
    expect(wrapper.find("script, iframe, style").exists()).toBe(false);
    expect(wrapper.text()).not.toContain("unknown component");
    expect(wrapper.text()).toContain("Still here");
    expect(wrapper.html()).not.toContain("onclick");
  });
});

describe("LessonDocument: video", () => {
  const video = (): DocumentTreeNode => ["video-embed", { provider: "youtube", id: "dQw4w9WgXcQ", title: "Writing a spec" }];

  it("shows a play button first and loads the player only after a click", async () => {
    const wrapper = await render({ document: tree(video()) });
    expect(wrapper.find("iframe").exists()).toBe(false);
    expect(wrapper.get("[data-testid=video-embed-play]").text()).toContain("Writing a spec");
    await wrapper.get("[data-testid=video-embed-play]").trigger("click");
    const frame = wrapper.get("iframe");
    expect(frame.attributes("src")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&autoplay=1");
    expect(frame.attributes("title")).toBe("Writing a spec");
    expect(frame.attributes("sandbox")).toContain("allow-scripts");
    // `allow` already grants fullscreen; the old `allowfullscreen` attribute next to it makes Chrome warn.
    expect(frame.attributes("allow")).toContain("fullscreen");
    expect(frame.attributes("allowfullscreen")).toBeUndefined();
  });

  it("uses Vimeo's player for a Vimeo video, and the id is never an HTML id", async () => {
    const wrapper = await render({ document: tree(["video-embed", { provider: "vimeo", id: "123456789" }]) });
    await wrapper.get("[data-testid=video-embed-play]").trigger("click");
    expect(wrapper.get("iframe").attributes("src")).toBe("https://player.vimeo.com/video/123456789?dnt=1&autoplay=1");
    expect(wrapper.find("[id='123456789']").exists()).toBe(false);
    expect(wrapper.html()).not.toMatch(/\sid="123456789"/);
  });

  it("in the author's page (embeds off) shows a label and never a player", async () => {
    const wrapper = await render({ document: tree(video()), props: { embeds: false } });
    expect(wrapper.find("[data-testid=video-embed-play]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=video-embed-preview]").text()).toContain("Writing a spec");
    expect(wrapper.find("iframe").exists()).toBe(false);
  });
});

describe("LessonDocument: diagrams", () => {
  it("shows the diagram text first and loads Mermaid in strict mode after mounting", async () => {
    // Read during the call: the drawing moves onto the page afterwards.
    let given: string | null | undefined;
    mermaid.run.mockImplementationOnce(({ nodes }: { nodes: HTMLElement[] }) => {
      given = nodes[0]?.textContent;
      return Promise.resolve();
    });
    const wrapper = await render({ document: tree(codeBlock({ code: "graph TD\n  A --> B", language: "mermaid" })) });
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: "strict", startOnLoad: false }));
    expect(given).toBe("graph TD\n  A --> B");
    expect(wrapper.find("[data-testid=code-block]").exists()).toBe(false);
  });

  it("keeps the text when a diagram can't be drawn, and tells only the author", async () => {
    mermaid.run.mockRejectedValue(new Error("Parse error"));
    const learner = await render({ document: tree(codeBlock({ code: "not a diagram", language: "mermaid" })) });
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    await flushPromises();
    expect(learner.get("[data-testid=mermaid]").text()).toContain("not a diagram");
    expect(learner.find("[data-testid=mermaid-failed]").exists()).toBe(false);

    const author = await render({
      document: tree(codeBlock({ code: "not a diagram", language: "mermaid" })),
      props: { embeds: false, authorView: true },
    });
    await vi.waitFor(() => expect(author.find("[data-testid=mermaid-failed]").exists()).toBe(true));
    expect(author.find("[role=alert]").exists()).toBe(false);
  });

  it("gives screen readers the diagram's text as its label, not the drawing", async () => {
    const wrapper = await render({ document: tree(codeBlock({ code: "graph TD\n  A --> B", language: "mermaid" })) });
    expect(wrapper.get("[data-testid=mermaid-label]").text()).toBe("Diagram: graph TD\n  A --> B");
    expect(wrapper.get("[data-testid=mermaid] pre").attributes("aria-hidden")).toBe("true");
  });

  it("keeps the last drawing on the page until the new one is ready", async () => {
    const draw = (label: string) => ({ nodes }: { nodes: HTMLElement[] }) => {
      if (nodes[0]) nodes[0].innerHTML = `<svg>${label}</svg>`;
      return Promise.resolve();
    };
    mermaid.run.mockImplementationOnce(draw("first"));
    const { default: LessonMermaid } = await import("~/features/documents/components/LessonMermaid.vue");
    const wrapper = await mountSuspended(LessonMermaid, { props: { source: "graph TD\n  A" } });
    const shown = () => wrapper.get("[data-testid=mermaid] > pre").text();
    await vi.waitFor(() => expect(shown()).toBe("first"));

    const ready = Promise.withResolvers<undefined>();
    mermaid.run.mockImplementationOnce(async (options: { nodes: HTMLElement[] }) => {
      await ready.promise;
      return draw("second")(options);
    });
    await wrapper.setProps({ source: "graph TD\n  B" });
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(2));
    expect(shown()).toBe("first");
    ready.resolve(undefined);
    await vi.waitFor(() => expect(shown()).toBe("second"));
  });

  it("draws only the newest text when it changes while a draw is running", async () => {
    let finishFirst: () => void = () => {};
    mermaid.run.mockImplementationOnce(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
    const { default: LessonMermaid } = await import("~/features/documents/components/LessonMermaid.vue");
    const wrapper = await mountSuspended(LessonMermaid, { props: { source: "graph TD\n  A" } });
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(1));
    await wrapper.setProps({ source: "graph TD\n  B" });
    await wrapper.setProps({ source: "graph TD\n  C" });
    finishFirst();
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(2));
    await flushPromises();
    expect(mermaid.run).toHaveBeenCalledTimes(2);
    expect(wrapper.get("[data-testid=mermaid] > pre").text()).toBe("graph TD\n  C");
  });

  it("opens the drawing in a dialog from the button and from a click on it, and leaves a failed one closed", async () => {
    const drawing = '<svg viewBox="0 0 400 200"><text>Boxes</text></svg>';
    mermaid.run.mockImplementationOnce(({ nodes }: { nodes: HTMLElement[] }) => {
      if (nodes[0]) nodes[0].innerHTML = drawing;
      return Promise.resolve();
    });
    const wrapper = await render({ document: tree(codeBlock({ code: "graph TD\n  A", language: "mermaid" })) });
    await vi.waitFor(() => expect(wrapper.find("[data-testid=mermaid-zoom]").exists()).toBe(true));
    const shown = () => document.querySelector("[role=dialog] [data-testid=mermaid-full] svg");
    for (const opener of ["[data-testid=mermaid-zoom]", "[data-testid=mermaid] > pre"]) {
      expect(shown()).toBeNull();
      await wrapper.get(opener).trigger("click");
      await vi.waitFor(() => expect(shown()?.getAttribute("width")).toBe("400"));
      document.querySelector<HTMLElement>("[role=dialog] [aria-label=Close]")!.click();
      await vi.waitFor(() => expect(shown()).toBeNull());
    }

    mermaid.run.mockRejectedValueOnce(new Error("Parse error"));
    const failed = await render({ document: tree(codeBlock({ code: "not a diagram", language: "mermaid" })) });
    await vi.waitFor(() => expect(mermaid.run).toHaveBeenCalledTimes(2));
    await flushPromises();
    expect(failed.find("[data-testid=mermaid-zoom]").exists()).toBe(false);
    await failed.get("[data-testid=mermaid] > pre").trigger("click");
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("never loads Mermaid for a page without a diagram", async () => {
    await render({ document: tree(["p", {}, "No diagram"], codeBlock({ code: "x", language: "ts" })) });
    expect(mermaid.run).not.toHaveBeenCalled();
    expect(mermaid.initialize).not.toHaveBeenCalled();
  });
});

describe("prose components", () => {
  it("are not registered globally, so the renderer reaches only the components our map names", async () => {
    const wrapper = await mountSuspended({ template: "<div />" });
    const app = wrapper.vm.$.appContext.app;
    expect(app.component("ProseH2")).toBeUndefined();
    expect(app.component("ProseScript")).toBeUndefined();
    expect(app.component("ProseCallout")).toBeUndefined();
  });
});

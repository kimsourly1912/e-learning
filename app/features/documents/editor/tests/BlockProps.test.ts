import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import BlockProps from "~/features/documents/editor/views/BlockProps.vue";

// The generic props form (M17): its fields come from the block catalog, so a test per block isn't needed; these check
// the form itself with a component that has text, choice and optional-choice props.

interface FormOptions {
  node: string;
  attrs: Record<string, unknown>;
}

async function form(options: FormOptions) {
  const { node, attrs } = options;
  return mountSuspended(BlockProps, { props: { node, attrs } });
}

describe("BlockProps", () => {
  it("shows a labelled field for each prop of the block, and none for the parser's props", async () => {
    const wrapper = await form({ node: "videoEmbed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ", title: null } });
    expect(wrapper.text()).toContain("Provider");
    expect(wrapper.text()).toContain("Video id");
    expect(wrapper.text()).toContain("Title");
    expect(wrapper.find("[data-testid=prop-id] input, input[data-testid=prop-id]").exists()).toBe(true);
    const image = await form({ node: "image", attrs: { src: "/files/lesson-images/x", alt: "", title: null } });
    expect(image.find("[data-testid=prop-src]").exists()).toBe(false);
  });

  it("says what the catalog's own rule says about a value, and that a required one is empty", async () => {
    const wrong = await form({ node: "tabsItem", attrs: { label: "x".repeat(41) } });
    expect(wrong.text()).toMatch(/At most 40 characters/);
    const empty = await form({ node: "tabsItem", attrs: { label: null } });
    expect(empty.text()).toContain("Required");
    const fine = await form({ node: "tabsItem", attrs: { label: "Fine" } });
    expect(fine.text()).not.toMatch(/Required|At most/);
  });

  it("reports a change with the prop's key and its value (empty is null, lines are numbers)", async () => {
    const wrapper = await form({ node: "codeBlock", attrs: { language: "ts", filename: "a.ts", highlights: null } });
    await wrapper.find("input[data-testid=prop-filename]").setValue("b.ts");
    await wrapper.find("input[data-testid=prop-highlights]").setValue("1, 3");
    await wrapper.find("input[data-testid=prop-filename]").setValue("");
    expect(wrapper.emitted("update")).toEqual([
      [{ key: "filename", value: "b.ts" }],
      [{ key: "highlights", value: [1, 3] }],
      [{ key: "filename", value: null }],
    ]);
  });

  it("can be limited to some of the fields (a diagram has only its language)", async () => {
    const wrapper = await mountSuspended(BlockProps, { props: { node: "codeBlock", attrs: { language: "mermaid" }, only: ["language"] } });
    expect(wrapper.find("[data-testid=prop-filename]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=prop-highlights]").exists()).toBe(false);
  });
});

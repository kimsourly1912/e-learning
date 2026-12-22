import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { COVER_MAX_BYTES } from "#shared/courses";
import CoverPanel from "~/features/authoring/components/CoverPanel.vue";

// A picked cover is checked in the browser with the server's schema: a wrong file is never handed to the page, and the
// reason shows under the buttons until a good file is picked.

function fileOf(options: { bytes: number; type: string }) {
  const { bytes, type } = options;
  return new File([new Uint8Array(bytes)], "cover", { type });
}

async function openPanel(props: { coverUrl?: string; saving?: "upload" | "remove" } = {}) {
  const wrapper = await mountSuspended(CoverPanel, { props: { coverUrl: null, saving: null, ...props } });
  const pick = async (file: File) => {
    const input = wrapper.get("input[type=file]");
    Object.defineProperty(input.element, "files", { value: [file], configurable: true });
    await input.trigger("change");
    await flushPromises();
  };
  return { wrapper, pick };
}

describe("CoverPanel", () => {
  it("keeps a file over 2 MB in the browser and says why, then takes a good one", async () => {
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ bytes: COVER_MAX_BYTES + 1024 * 1024, type: "image/png" }));
    expect(wrapper.get("[data-testid=cover-error]").text()).toBe("This image is 3.0 MB. It can be at most 2 MB: choose a smaller one.");
    expect(wrapper.emitted("pick")).toBeUndefined();

    const good = fileOf({ bytes: 10, type: "image/png" });
    await pick(good);
    await vi.waitFor(() => expect(wrapper.emitted("pick")).toEqual([[good]]));
    expect(wrapper.find("[data-testid=cover-error]").exists()).toBe(false);
    expect(wrapper.text()).toContain("at most 2 MB");
  });

  it("refuses a file of another type", async () => {
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ bytes: 10, type: "image/svg+xml" }));
    expect(wrapper.get("[data-testid=cover-error]").text()).toBe("This file type is not allowed. Choose a PNG, JPEG or WebP image.");
    expect(wrapper.emitted("pick")).toBeUndefined();
  });

  it("turns both buttons off while the cover is being saved", async () => {
    const { wrapper } = await openPanel({ coverUrl: "/files/covers/a.png", saving: "remove" });
    const buttons = wrapper.findAll("button");
    expect(buttons.map((button) => button.text())).toEqual(["Replace", "Remove"]);
    for (const button of buttons) expect(button.attributes("disabled")).toBeDefined();
  });
});

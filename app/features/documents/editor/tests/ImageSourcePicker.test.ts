import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { UPopover } from "#components";
import ImageSourcePicker from "~/features/documents/editor/views/ImageSourcePicker.vue";

// The picker names the popover it sits in: two pictures' buttons can share an id, so a name by id could be the other's.

const Host = defineComponent({
  setup: () => () => h(UPopover, { open: true }, { default: () => h("button", "Description"), content: () => h(ImageSourcePicker, { name: "Add an image" }) }),
});

describe("ImageSourcePicker", () => {
  it("gives its popover a name of its own", async () => {
    await mountSuspended(Host);
    const dialog = await vi.waitFor(() => {
      const found = document.querySelector("[role=dialog]");
      if (!found) throw new Error("not open yet");
      return found;
    });
    await vi.waitFor(() => expect(dialog.getAttribute("aria-label")).toBe("Add an image"));
    expect(dialog.hasAttribute("aria-labelledby")).toBe(false);
  });

  it("offers Try again only when the same picture could work", async () => {
    const wrapper = await mountSuspended(ImageSourcePicker, { props: { problem: { name: "a.png", message: "Too big", retry: false } } });
    const labels = () => wrapper.findAll("button:not([role=tab])").map((button) => button.text());
    expect(wrapper.get("[data-testid=image-upload-error]").text()).toContain("a.png");
    expect(labels()).toEqual(["Choose another"]);
    await wrapper.setProps({ problem: { name: "a.png", message: "No connection", retry: true } });
    expect(labels()).toEqual(["Try again", "Choose another"]);
    await wrapper.findAll("button:not([role=tab])")[0]!.trigger("click");
    expect(wrapper.emitted("retry")).toHaveLength(1);
  });

  it("takes dropped files, only the first where one picture is asked for", async () => {
    const files = [new File(["a"], "a.png"), new File(["b"], "b.png")];
    const dataTransfer = { types: ["Files"], files };
    for (const multiple of [true, false]) {
      const wrapper = await mountSuspended(ImageSourcePicker, { props: { multiple } });
      await wrapper.get("[data-testid=image-source]").trigger("drop", { dataTransfer });
      expect(wrapper.emitted("pick")).toEqual([[{ sources: multiple ? files : [files[0]], byButton: undefined }]]);
    }
  });
});

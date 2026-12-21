import { mountSuspended } from "@nuxt/test-utils/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import PageTabs from "~/components/PageTabs.vue";

const items = [{ label: "Outline", value: "outline" }, { label: "Details", value: "details" }, { label: "Final exam", value: "exam" }];

function mountTabs(modelValue: string) {
  return mountSuspended(PageTabs, { props: { items, modelValue } });
}

// A 300px row; the arrows' tests set how wide the tabs are.
function mockRow(scrollWidth: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scrollWidth);
}

describe("PageTabs", () => {
  afterEach(() => vi.restoreAllMocks());

  it("marks the model's tab and asks for the one pressed", async () => {
    const wrapper = await mountTabs("details");
    expect(wrapper.get("[aria-selected=true]").text()).toBe("Details");
    await wrapper.findAll("[role=tab]")[2]?.trigger("mousedown", { button: 0 });
    expect(wrapper.emitted("update:modelValue")).toEqual([["exam"]]);
  });

  it("scrolls the row to the middle of the active tab, on load and when it changes", async () => {
    // 100px tabs side by side.
    mockRow(300);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const tabs = [...(this.parentElement?.querySelectorAll("[role=tab]") ?? [])];
      return { left: this.getAttribute("role") === "tab" ? tabs.indexOf(this) * 100 : 0 } as DOMRect;
    });
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);

    const wrapper = await mountTabs("exam");
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 100, behavior: "instant" });
    await wrapper.setProps({ modelValue: "outline" });
    expect(scrollTo).toHaveBeenLastCalledWith({ left: -100, behavior: "auto" });
  });

  it("shows an arrow only on a side that hides tabs, and the arrow scrolls that way", async () => {
    mockRow(400);
    const scrollBy = vi.spyOn(HTMLElement.prototype, "scrollBy").mockImplementation(() => undefined);
    const wrapper = await mountTabs("outline");
    const row = wrapper.get("[data-testid=tabs-row]");
    const arrows = () => ["left", "right"].filter((side) => wrapper.find(`[data-testid=tabs-${side}]`).exists());
    const scrollRow = async (left: number) => {
      row.element.scrollLeft = left;
      await row.trigger("scroll");
    };

    await scrollRow(0);
    expect(arrows()).toEqual(["right"]);
    await wrapper.get("[data-testid=tabs-right]").trigger("click");
    expect(scrollBy).toHaveBeenLastCalledWith({ left: 180, behavior: "auto" });
    await scrollRow(50);
    expect(arrows()).toEqual(["left", "right"]);
    await scrollRow(100);
    expect(arrows()).toEqual(["left"]);
    await wrapper.get("[data-testid=tabs-left]").trigger("click");
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -180, behavior: "auto" });
  });

  it("shows no arrow when every tab fits", async () => {
    mockRow(300);
    // The test DOM would take a scroll position below 0, which a browser never does.
    vi.spyOn(HTMLElement.prototype, "scrollTo").mockImplementation(() => undefined);
    const wrapper = await mountTabs("outline");
    await wrapper.get("[data-testid=tabs-row]").trigger("scroll");
    expect(wrapper.find("[data-testid=tabs-left], [data-testid=tabs-right]").exists()).toBe(false);
  });
});

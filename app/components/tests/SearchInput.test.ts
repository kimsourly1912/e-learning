import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it, vi } from "vitest";
import SearchInput from "~/components/SearchInput.vue";

const CLEAR = "button[aria-label='Clear search']";

describe("SearchInput", () => {
  it("has no clear button while empty", async () => {
    const wrapper = await mountSuspended(SearchInput, { props: { modelValue: "" } });
    expect(wrapper.find(CLEAR).exists()).toBe(false);
    // Only the leading search icon: none on the right.
    expect(wrapper.findAll("[class*='lucide']")).toHaveLength(1);
  });

  it("keeps room for the clear button when text arrives after it was empty", async () => {
    const wrapper = await mountSuspended(SearchInput, { props: { modelValue: "" } });
    await wrapper.setProps({ modelValue: "sql" });
    expect(wrapper.find("input").classes()).toContain("pe-10");
  });

  it("says what was typed once, after the typing pauses", async () => {
    const wrapper = await mountSuspended(SearchInput, { props: { modelValue: "" } });
    vi.useFakeTimers();
    try {
      await wrapper.find("input").setValue("s");
      vi.advanceTimersByTime(200);
      await wrapper.setProps({ modelValue: "s" });
      await wrapper.find("input").setValue("sql");
      await wrapper.setProps({ modelValue: "sql" });
      vi.advanceTimersByTime(299);
      expect(wrapper.emitted("search")).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(wrapper.emitted("search")).toEqual([["sql"]]);
    }
    finally {
      vi.useRealTimers();
    }
  });

  it("empties the box and says so when the clear button is pressed", async () => {
    const wrapper = await mountSuspended(SearchInput, { props: { modelValue: "sql" }, attrs: { name: "q" } });
    expect(wrapper.find("input").attributes("name")).toBe("q");
    await wrapper.find(CLEAR).trigger("click");
    expect(wrapper.emitted("update:modelValue")).toEqual([[""]]);
    expect(wrapper.emitted("clear")).toHaveLength(1);
  });
});

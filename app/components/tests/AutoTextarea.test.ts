import { mountSuspended } from "@nuxt/test-utils/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import AutoTextarea from "../AutoTextarea.vue";

// The box is measured again when it gets a width (its hidden tab opens, the screen turns), not only when typed in.

let resizeTo: (width: number) => void = () => {};
let wrapper: Awaited<ReturnType<typeof mountSuspended>>;

afterEach(() => {
  wrapper.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AutoTextarea", () => {
  it("grows to its text once its hidden tab opens, and keeps the least rows until then", async () => {
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: (entries: unknown[]) => void) {
        resizeTo = (width) => callback([{ contentRect: { width } }]);
      }

      observe() {}
      disconnect() {}
    });
    wrapper = await mountSuspended(AutoTextarea, { props: { modelValue: "Five lines of text", rows: 2 } });
    const box = wrapper.get("textarea").element;
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ paddingTop: "8px", paddingBottom: "8px", lineHeight: "20px" } as CSSStyleDeclaration);
    Object.defineProperty(box, "scrollHeight", { value: 116, configurable: true });
    resizeTo(0);
    expect(Number(box.rows)).toBe(2);
    resizeTo(300);
    expect(Number(box.rows)).toBe(5);
  });
});

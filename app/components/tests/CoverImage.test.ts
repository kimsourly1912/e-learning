import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h } from "vue";
import CoverImage from "~/components/CoverImage.vue";

// A cover shows a skeleton until the image arrives, then fades in; a missing or broken image shows the fallback.
// decode() is held open so the test, not happy-dom, decides when the image has loaded or failed.

const SKELETON = "[data-testid=cover-image-skeleton]";
const fallback = { fallback: () => h("p", { "data-testid": "fallback" }, "No cover") };

beforeEach(() => {
  vi.spyOn(HTMLImageElement.prototype, "decode").mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CoverImage", () => {
  it("holds a skeleton and a blurred, hidden image until the image loads, then shows it sharp", async () => {
    const wrapper = await mountSuspended(CoverImage, { props: { src: "/files/covers/a/b.png" } });
    const img = wrapper.get("img");
    expect(wrapper.find(SKELETON).exists()).toBe(true);
    expect(img.classes()).toEqual(expect.arrayContaining(["opacity-0", "blur-md"]));
    expect(img.attributes("loading")).toBe("lazy");

    await img.trigger("load");
    expect(wrapper.find(SKELETON).exists()).toBe(false);
    expect(img.classes()).toEqual(expect.arrayContaining(["opacity-100", "blur-0"]));
  });

  it("swaps a broken image for the fallback", async () => {
    const wrapper = await mountSuspended(CoverImage, { props: { src: "/files/covers/a/gone.png" }, slots: fallback });
    expect(wrapper.find("[data-testid=fallback]").exists()).toBe(false);
    await wrapper.get("img").trigger("error");
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.get("[data-testid=fallback]").text()).toBe("No cover");
  });

  it("shows the fallback with no src and renders nothing without one", async () => {
    const withFallback = await mountSuspended(CoverImage, { props: { src: null }, slots: fallback });
    expect(withFallback.find("[data-testid=fallback]").exists()).toBe(true);
    const bare = await mountSuspended(CoverImage, { props: { src: null } });
    expect(bare.find("div").exists()).toBe(false);
  });

  it("loads the page's main image eagerly and first", async () => {
    const wrapper = await mountSuspended(CoverImage, { props: { src: "/files/covers/a/b.png", eager: true } });
    expect(wrapper.get("img").attributes()).toMatchObject({ loading: "eager", fetchpriority: "high" });
  });

  it("marks an image loaded when decode settles before any load event reaches it", async () => {
    vi.mocked(HTMLImageElement.prototype.decode).mockResolvedValue(undefined);
    const wrapper = await mountSuspended(CoverImage, { props: { src: "/files/covers/a/b.png" } });
    await flushPromises();
    expect(wrapper.get("img").attributes("data-status")).toBe("loaded");
  });

  it("goes back to the skeleton when the src changes", async () => {
    const wrapper = await mountSuspended(CoverImage, { props: { src: "/files/covers/a/b.png" } });
    await wrapper.get("img").trigger("load");
    await wrapper.setProps({ src: "/files/covers/a/c.png" });
    expect(wrapper.find(SKELETON).exists()).toBe(true);
  });
});

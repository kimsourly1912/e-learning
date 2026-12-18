import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AuthorAddress from "../AuthorAddress.vue";
import type { AddressInfo } from "../address";

// The read-only Address of a course or lesson: Copy and Open, and a line saying when a draft's address goes live.

const toast = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toast);

const writeText = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => {
  document.body.innerHTML = "";
});

const LIVE: AddressInfo = { path: "/courses/c1", live: true, canOpen: true };
const DRAFT: AddressInfo = { path: "/courses/c1", live: false, canOpen: false };

async function mountAddress(address: AddressInfo, label?: string) {
  return mountSuspended(AuthorAddress, { props: { address, label } });
}

describe("AuthorAddress", () => {
  it("shows the full address read only: an element of text, not a field the author could edit", async () => {
    const wrapper = await mountAddress(LIVE, "Course address");
    expect(wrapper.text()).toContain("Course address");
    expect(wrapper.get("[data-testid=author-address-url]").text()).toMatch(/^https?:\/\/.+\/courses\/c1$/);
    expect(wrapper.find("input, textarea").exists()).toBe(false);
  });

  it("copies the full address, then says so", async () => {
    writeText.mockResolvedValue(undefined);
    const wrapper = await mountAddress(LIVE);
    await wrapper.get("[data-testid=author-address-copy]").trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^https?:\/\/.+\/courses\/c1$/));
    expect(toast.add).toHaveBeenCalledWith({ title: "Address copied" });
  });

  it("says plainly when the browser refuses to copy", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    const wrapper = await mountAddress(LIVE);
    await wrapper.get("[data-testid=author-address-copy]").trigger("click");
    await flushPromises();
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("Couldn't copy") }));
  });

  it("opens a live address in a new tab and has no draft note", async () => {
    const wrapper = await mountAddress(LIVE);
    const open = wrapper.get("[data-testid=author-address-open]");
    expect(open.attributes("href")).toBe("/courses/c1");
    expect(open.attributes("target")).toBe("_blank");
    expect(wrapper.find("[data-testid=author-address-note]").exists()).toBe(false);
  });

  it("on a draft says the address goes live at publish and offers Copy but no Open", async () => {
    const wrapper = await mountAddress(DRAFT);
    expect(wrapper.get("[data-testid=author-address-note]").text()).toBe("This address goes live when you publish the course.");
    expect(wrapper.find("[data-testid=author-address-copy]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=author-address-open]").exists()).toBe(false);
  });

  it("opens a player address on a draft when the box says it can (a video or quiz lesson)", async () => {
    const wrapper = await mountAddress({ path: "/learn/c1/l1", live: false, canOpen: true });
    expect(wrapper.get("[data-testid=author-address-open]").attributes("href")).toBe("/learn/c1/l1");
    expect(wrapper.get("[data-testid=author-address-note]").text()).toContain("goes live when you publish the course");
  });
});

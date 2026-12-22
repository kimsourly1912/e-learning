import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SiteHeader from "~/components/SiteHeader.vue";

const rpc = vi.hoisted(() => ({ me: { summary: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("SiteHeader logo", () => {
  it("draws the logo with <use>, so it takes the header's text color", async () => {
    const wrapper = await mountSuspended(SiteHeader);
    const logo = wrapper.get("header svg[role=img][aria-label=E-learning]");
    expect(logo.get("use").attributes("href")).toBe("/logo.svg#logo");
  });

  // Without the group the header logo disappears with no error, and a fixed text color inside it stops following the mode.
  it("keeps the group the header points at, with no text color of its own", () => {
    const file = readFileSync(resolve(process.cwd(), "public/logo.svg"), "utf8");
    const group = new DOMParser().parseFromString(file, "image/svg+xml").querySelector("g#logo");
    expect(group).not.toBeNull();
    expect(group?.outerHTML).not.toMatch(/#18181b|#fafafa/i);
  });
});

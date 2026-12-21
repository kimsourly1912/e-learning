import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import StatsPage from "~/pages/author/stats.vue";

const rpc = vi.hoisted(() => ({ stats: { overview: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

beforeEach(() => {
  vi.resetAllMocks();
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
});

const empty = {
  courses: [],
  totals: { learners: 0, lessonCompletions: 0, passedTries: 0, closedTries: 0, passRatePercent: null, passedLearners: 0 },
};

describe("author stats page", () => {
  it("shows a failed load with a retry, and the retry loads the stats", async () => {
    rpc.stats.overview.mockRejectedValueOnce(new ORPCError("INTERNAL", { status: 500 }));
    rpc.stats.overview.mockResolvedValueOnce(empty);
    const wrapper = await mountSuspended(StatsPage, { route: "/author/stats" });
    await flushPromises();
    expect(wrapper.find("[data-testid=stats-load-error]").exists()).toBe(true);

    await wrapper.get("[data-testid=stats-retry]").trigger("click");
    await flushPromises();
    expect(rpc.stats.overview).toHaveBeenCalledTimes(2);
    expect(wrapper.find("[data-testid=stats-load-error]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=stats-empty]").exists()).toBe(true);
  });

  it("explains a 403 with no retry", async () => {
    rpc.stats.overview.mockRejectedValue(new ORPCError("FORBIDDEN", { status: 403 }));
    const wrapper = await mountSuspended(StatsPage, { route: "/author/stats" });
    await flushPromises();
    expect(wrapper.text()).toContain("This area is for the course author only.");
    expect(wrapper.find("[data-testid=stats-retry]").exists()).toBe(false);
  });
});

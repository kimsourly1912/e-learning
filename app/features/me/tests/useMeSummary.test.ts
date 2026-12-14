import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestMeSummary, useMeSummary } from "~/features/me";

const rpc = vi.hoisted(() => ({ me: { summary: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const progress = (slug: string, percentDone = 50) => ({
  slug,
  lessonCount: 2,
  completedCount: 1,
  percentDone,
  examStatus: "locked" as const,
  continueLessonId: "l1",
});
const signedIn = (courses: ReturnType<typeof progress>[] = []) => ({
  signedIn: true as const,
  profile: { nickname: "Learner1", avatarId: "owl" as const },
  points: { totalPoints: 30, currentStreak: 2 },
  continueLearning: null,
  courses,
});

beforeEach(() => {
  vi.resetAllMocks();
  useState("me:summary").value = { status: "idle", summary: null, courses: {} };
});

describe("requestMeSummary", () => {
  it("joins the header's and the page's asks of one tick into one call", async () => {
    rpc.me.summary.mockResolvedValue(signedIn([progress("a")]));
    const { me, pending, progressOf } = useMeSummary();
    expect(pending.value).toBe(true);
    await Promise.all([requestMeSummary(), requestMeSummary({ courseSlugs: ["a", "b"] }), requestMeSummary({ courseSlugs: ["b", "c"] })]);
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(1);
    expect(rpc.me.summary).toHaveBeenCalledWith({ courseSlugs: ["a", "b", "c"] });
    expect(pending.value).toBe(false);
    expect(me.value?.points?.currentStreak).toBe(2);
    expect(progressOf("a")?.percentDone).toBe(50);
    expect(progressOf("b")).toBeNull();
  });

  it("sends more than 50 slugs in pieces of 50", async () => {
    rpc.me.summary.mockResolvedValue(signedIn());
    const slugs = Array.from({ length: 120 }, (_, index) => `course-${index}`);
    await requestMeSummary({ courseSlugs: slugs });
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(3);
    expect(rpc.me.summary.mock.calls.map(([input]) => input.courseSlugs.length)).toEqual([50, 50, 20]);
  });

  it("shows nothing for a visitor", async () => {
    rpc.me.summary.mockResolvedValue({ signedIn: false });
    const { me, pending } = useMeSummary();
    await requestMeSummary({ courseSlugs: ["a"] });
    await flushPromises();
    expect(me.value).toBeNull();
    expect(pending.value).toBe(false);
  });

  it("falls back to the signed-out look on an error", async () => {
    rpc.me.summary.mockRejectedValue(new ORPCError("INTERNAL", { status: 500 }));
    const { me, pending, progressOf } = useMeSummary();
    await requestMeSummary({ courseSlugs: ["a"] });
    await flushPromises();
    expect(me.value).toBeNull();
    expect(pending.value).toBe(false);
    expect(progressOf("a")).toBeNull();
  });

  it("keeps earlier courses and drops one that is no longer started", async () => {
    const { progressOf } = useMeSummary();
    rpc.me.summary.mockResolvedValueOnce(signedIn([progress("a"), progress("b")]));
    await requestMeSummary({ courseSlugs: ["a", "b"] });
    await flushPromises();
    rpc.me.summary.mockResolvedValueOnce(signedIn([progress("c", 10)]));
    await requestMeSummary({ courseSlugs: ["b", "c"] });
    await flushPromises();
    expect(progressOf("a")?.percentDone).toBe(50);
    expect(progressOf("b")).toBeNull();
    expect(progressOf("c")?.percentDone).toBe(10);
  });
});

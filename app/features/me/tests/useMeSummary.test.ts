import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestMeSummary, resetMeSummary, showSavedProfile, useMeCourses, useMeSummary } from "~/features/me";

const rpc = vi.hoisted(() => ({ me: { summary: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const progress = (courseId: string, percentDone = 50) => ({
  courseId,
  lessonCount: 2,
  completedCount: 1,
  completedLessonIds: ["l1"],
  percentDone,
  examEnabled: true,
  examStatus: "locked" as const,
  certificate: null,
  continueLessonId: "l1",
});
const signedIn = (courses: ReturnType<typeof progress>[] = []) => ({
  signedIn: true as const,
  isAuthor: false,
  profile: { nickname: "Learner1", avatarId: "owl" as const },
  points: { totalPoints: 30, currentStreak: 2 },
  continueLearning: null,
  courses,
  ownedCourseIds: [] as string[],
});

beforeEach(() => {
  vi.resetAllMocks();
  useState("me:summary").value = { status: "idle", summary: null, courses: {} };
});

describe("requestMeSummary", () => {
  it("says who owns an asked course, and nothing before an answer covered it", async () => {
    rpc.me.summary.mockResolvedValue({ ...signedIn(), ownedCourseIds: ["mine"] });
    const { ownsCourse } = useMeSummary();
    expect(ownsCourse("other")).toBeUndefined();
    await requestMeSummary({ courseIds: ["mine", "other"] });
    expect(ownsCourse("mine")).toBe(true);
    expect(ownsCourse("other")).toBe(false);
    expect(ownsCourse("never-asked")).toBeUndefined();
  });

  it("joins the header's and the page's asks of one tick into one call", async () => {
    rpc.me.summary.mockResolvedValue(signedIn([progress("a")]));
    const { me, pending, progressOf } = useMeSummary();
    expect(pending.value).toBe(true);
    await Promise.all([requestMeSummary(), requestMeSummary({ courseIds: ["a", "b"] }), requestMeSummary({ courseIds: ["b", "c"] })]);
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(1);
    expect(rpc.me.summary).toHaveBeenCalledWith({ courseIds: ["a", "b", "c"] });
    expect(pending.value).toBe(false);
    expect(me.value?.points?.currentStreak).toBe(2);
    expect(progressOf("a")?.percentDone).toBe(50);
    expect(progressOf("b")).toBeNull();
  });

  it("sends more than 50 course ids in pieces of 50", async () => {
    rpc.me.summary.mockResolvedValue(signedIn());
    const ids = Array.from({ length: 120 }, (_, index) => `course-${index}`);
    await requestMeSummary({ courseIds: ids });
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(3);
    expect(rpc.me.summary.mock.calls.map(([input]) => input.courseIds.length)).toEqual([50, 50, 20]);
  });

  it("shows nothing for a visitor", async () => {
    rpc.me.summary.mockResolvedValue({ signedIn: false });
    const { me, pending } = useMeSummary();
    await requestMeSummary({ courseIds: ["a"] });
    await flushPromises();
    expect(me.value).toBeNull();
    expect(pending.value).toBe(false);
  });

  it("falls back to the signed-out look on an error", async () => {
    rpc.me.summary.mockRejectedValue(new ORPCError("INTERNAL", { status: 500 }));
    const { me, pending, progressOf } = useMeSummary();
    await requestMeSummary({ courseIds: ["a"] });
    await flushPromises();
    expect(me.value).toBeNull();
    expect(pending.value).toBe(false);
    expect(progressOf("a")).toBeNull();
  });

  it("keeps earlier courses and drops one that is no longer started", async () => {
    const { progressOf } = useMeSummary();
    rpc.me.summary.mockResolvedValueOnce(signedIn([progress("a"), progress("b")]));
    await requestMeSummary({ courseIds: ["a", "b"] });
    await flushPromises();
    rpc.me.summary.mockResolvedValueOnce(signedIn([progress("c", 10)]));
    await requestMeSummary({ courseIds: ["b", "c"] });
    await flushPromises();
    expect(progressOf("a")?.percentDone).toBe(50);
    expect(progressOf("b")).toBeNull();
    expect(progressOf("c")?.percentDone).toBe(10);
  });
});

describe("showSavedProfile", () => {
  it("puts the saved nickname and avatar into the summary at once, keeping the rest", async () => {
    rpc.me.summary.mockResolvedValue(signedIn([progress("a")]));
    await requestMeSummary({ courseIds: ["a"] });
    const { me, progressOf } = useMeSummary();
    showSavedProfile({ nickname: "NewName", avatarId: "fox" });
    expect(me.value?.profile).toEqual({ nickname: "NewName", avatarId: "fox" });
    expect(me.value?.points?.totalPoints).toBe(30);
    expect(progressOf("a")?.percentDone).toBe(50);
    expect(rpc.me.summary).toHaveBeenCalledTimes(1);
  });

  it("keeps the saved avatar when an answer sent before the save arrives after it", async () => {
    let answer: (value: unknown) => void = () => {};
    rpc.me.summary.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const asked = requestMeSummary();
    await Promise.resolve();
    expect(rpc.me.summary).toHaveBeenCalledTimes(1);
    showSavedProfile({ nickname: "NewName", avatarId: "fox" });
    answer(signedIn());
    await asked;
    const { me } = useMeSummary();
    expect(me.value?.profile).toEqual({ nickname: "NewName", avatarId: "fox" });
    expect(me.value?.points?.totalPoints).toBe(30);
    expect(rpc.me.summary).toHaveBeenCalledTimes(1);

    // A call sent after the save trusts its own answer (a later change from another tab, say).
    rpc.me.summary.mockResolvedValue({ ...signedIn(), profile: { nickname: "Other", avatarId: "cat" } });
    await requestMeSummary();
    expect(me.value?.profile).toEqual({ nickname: "Other", avatarId: "cat" });
  });

  it("asks again when no answer is here yet", async () => {
    rpc.me.summary.mockResolvedValue({ ...signedIn(), profile: { nickname: "NewName", avatarId: "fox" } });
    showSavedProfile({ nickname: "NewName", avatarId: "fox" });
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(1);
    expect(useMeSummary().me.value?.profile?.avatarId).toBe("fox");
  });
});

describe("resetMeSummary", () => {
  // The page's course is asked for again: a sign-in check that changes the account after the page asked (main's e2e
  // failure after M16) left the course page with no progress panel.
  it("asks again for the course ids of the pages on screen, and forgets them once a page is gone", async () => {
    rpc.me.summary.mockResolvedValue(signedIn([progress("a")]));
    const CoursePage = defineComponent({
      setup() {
        const { progressOf } = useMeCourses(() => ["a"]);
        return () => h("p", progressOf("a") ? "started" : "not started");
      },
    });
    const wrapper = await mountSuspended(CoursePage);
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenLastCalledWith({ courseIds: ["a"] });
    expect(wrapper.text()).toBe("started");

    resetMeSummary();
    expect(wrapper.text()).toBe("started");
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(2);
    expect(rpc.me.summary).toHaveBeenLastCalledWith({ courseIds: ["a"] });
    expect(wrapper.text()).toBe("started");

    wrapper.unmount();
    resetMeSummary();
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenLastCalledWith({ courseIds: [] });
  });
});

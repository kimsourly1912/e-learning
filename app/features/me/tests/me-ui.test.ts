import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SiteHeader from "~/components/SiteHeader.vue";
import CourseCard from "~/features/catalog/components/CourseCard.vue";
import { setSignedIn, useSignedIn, useSignedInKnown } from "~/features/auth";
import { ContinueLearning, CourseProgress } from "~/features/me";
import type { MeSummaryView } from "#shared/contracts/me";
import type { VueWrapper } from "@vue/test-utils";

const rpc = vi.hoisted(() => ({ me: { summary: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

beforeEach(() => {
  vi.resetAllMocks();
  useState("me:summary").value = { status: "idle", summary: null, courses: {} };
  useSignedIn().value = false;
  useSignedInKnown().value = false;
});

/** A summary call that answers when the test says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const base = {
  signedIn: true as const,
  isAuthor: false,
  isAdmin: false,
  applicationsOpen: false,
  applicationStatus: "none" as const,
  reapplyAt: null,
  profile: { nickname: "Learner1", avatarId: "owl" as const },
  points: { totalPoints: 30, currentStreak: 1 },
  continueLearning: null,
  courses: [],
  ownedCourseIds: [],
};

const course = {
  id: "0190a1b2-0000-7000-8000-00000000000c",
  title: "Intro",
  summary: "",
  authorName: null,
  coverUrl: null,
  category: { slug: "c", name: "C" },
  lessonCount: 2,
  estimatedSeconds: 600,
};

describe("SiteHeader with the summary", () => {
  it("shows the streak and points chip and the preset avatar SVG for a signed-in learner", async () => {
    useSignedIn().value = true;
    rpc.me.summary.mockResolvedValue({ ...base, points: { totalPoints: 30, currentStreak: 3 } });
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(1);
    expect(wrapper.get("[data-testid=header-streak]").text()).toBe("3");
    expect(wrapper.get("[data-testid=header-points]").text()).toBe("30 pts");
    expect(wrapper.get("[data-testid=header-avatar]").attributes("src")).toBe("/avatars/owl.svg");
  });

  it("shows no chip when there are no points and keeps the plain avatar when the profile is missing", async () => {
    useSignedIn().value = true;
    rpc.me.summary.mockResolvedValue({ ...base, points: null, profile: null });
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    expect(wrapper.find("[data-testid=header-chip]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=header-avatar]").exists()).toBe(false);
    expect(wrapper.find("a[href='/settings']").exists()).toBe(true);
  });

  // [who, what the summary says, the account links expected]
  const LINKS = [
    ["a learner", {}, ["/my-learning"]],
    ["an author, who is a learner on other courses", { isAuthor: true }, ["/my-learning", "/author"]],
    ["an admin", { isAdmin: true }, ["/my-learning", "/admin"]],
    ["an author and admin", { isAuthor: true, isAdmin: true }, ["/my-learning", "/author", "/admin"]],
    ["a learner while applications are open", { applicationsOpen: true }, ["/my-learning", "/become-an-author"]],
    ["a learner whose request is waiting", { applicationsOpen: true, applicationStatus: "pending" }, ["/my-learning"]],
    ["a rejected learner", { applicationsOpen: true, applicationStatus: "rejected" }, ["/my-learning", "/become-an-author"]],
    ["an author while applications are open", { applicationsOpen: true, isAuthor: true }, ["/my-learning", "/author"]],
  ] as const;
  const ACCOUNT_LINKS = ["/my-learning", "/author", "/admin", "/become-an-author"];
  const accountLinks = (wrapper: VueWrapper) =>
    wrapper.findAll("a").map((link) => link.attributes("href") ?? "").filter((href) => ACCOUNT_LINKS.includes(href));

  it.each(LINKS)("links %s to its pages", async (_who, change, expected) => {
    useSignedIn().value = true;
    useSignedInKnown().value = true;
    rpc.me.summary.mockResolvedValue({ ...base, ...change });
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    expect(accountLinks(wrapper)).toEqual([...expected]);
  });

  it("gives a visitor no account link", async () => {
    useSignedInKnown().value = true;
    rpc.me.summary.mockResolvedValue({ signedIn: false });
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    expect(accountLinks(wrapper)).toEqual([]);
    expect(wrapper.text()).toContain("Sign in");
  });

  it("renders the links that wait for the summary, each marked for its <html> hint class to pick", async () => {
    useSignedIn().value = true;
    rpc.me.summary.mockReturnValue(new Promise(() => {}));
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    expect(wrapper.get("[data-testid=header-author-link]").classes()).toContain("author-only");
    expect(wrapper.get("[data-testid=header-admin-link]").classes()).toContain("admin-only");
    expect(wrapper.get("[data-testid=header-apply-link]").classes()).toContain("apply-only");
    expect(wrapper.get("[data-testid=header-learner-link]").classes()).not.toContain("author-only");
  });

  it("keeps the hints and the <html> classes in step with the summary's answer", async () => {
    useSignedIn().value = true;
    rpc.me.summary.mockResolvedValue({ ...base, isAuthor: true, isAdmin: true });
    await mountSuspended(SiteHeader);
    await flushPromises();
    for (const [name, key] of [["is-author", "auth:author"], ["is-admin", "auth:admin"]] as const) {
      expect(document.documentElement.classList.contains(name)).toBe(true);
      expect(localStorage.getItem(key)).toBe("1");
    }
    expect(document.documentElement.classList.contains("can-apply")).toBe(false);

    rpc.me.summary.mockResolvedValue({ signedIn: false });
    await mountSuspended(SiteHeader);
    await flushPromises();
    for (const [name, key] of [["is-author", "auth:author"], ["is-admin", "auth:admin"]] as const) {
      expect(document.documentElement.classList.contains(name)).toBe(false);
      expect(localStorage.getItem(key)).toBeNull();
    }
  });

  it("shortens big point totals and keeps the exact number in the aria-label", async () => {
    useSignedIn().value = true;
    rpc.me.summary.mockResolvedValue({ ...base, points: { totalPoints: 1_234_567, currentStreak: 3 } });
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    const points = wrapper.get("[data-testid=header-points]");
    expect(points.text()).toBe("1.2M pts");
    expect(points.attributes("aria-label")).toBe("1234567 points");
  });

  it("asks again after a sign-in: a skeleton and no account link until the answer, then the avatar", async () => {
    setSignedIn(false);
    rpc.me.summary.mockResolvedValueOnce({ signedIn: false });
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    const answer = deferred<Extract<MeSummaryView, { signedIn: true }>>();
    rpc.me.summary.mockReturnValueOnce(answer.promise);

    setSignedIn(true);
    await flushPromises();
    expect(rpc.me.summary).toHaveBeenCalledTimes(2);
    expect(wrapper.find("[data-testid=header-avatar-pending]").exists()).toBe(true);
    // My learning is everyone's; the hinted links are the previous account's until the answer.
    expect(wrapper.find("[data-testid=header-learner-link]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=header-author-link]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=header-admin-link]").exists()).toBe(false);

    answer.resolve({ ...base, isAuthor: true, points: null });
    await flushPromises();
    expect(wrapper.get("[data-testid=header-avatar]").attributes("src")).toBe("/avatars/owl.svg");
    expect(wrapper.find("[data-testid=header-author-link]").exists()).toBe(true);
  });

  it("drops a visitor's answer that arrives after the sign-in's answer", async () => {
    setSignedIn(false);
    const late = deferred<{ signedIn: false }>();
    rpc.me.summary.mockReturnValueOnce(late.promise).mockResolvedValueOnce(base);
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();

    setSignedIn(true);
    await flushPromises();
    late.resolve({ signedIn: false });
    await flushPromises();
    expect(wrapper.get("[data-testid=header-avatar]").attributes("src")).toBe("/avatars/owl.svg");
  });

  it("shows no chip and no avatar image for a visitor or after an error", async () => {
    rpc.me.summary.mockRejectedValue(new Error("boom"));
    const wrapper = await mountSuspended(SiteHeader);
    await flushPromises();
    expect(wrapper.find("[data-testid=header-chip]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=header-avatar]").exists()).toBe(false);
    expect(wrapper.text()).toContain("Sign in");
  });
});

describe("CourseCard progress bar", () => {
  it("shows the bar only when a percent is given", async () => {
    const started = await mountSuspended(CourseCard, { props: { course, percentDone: 40 } });
    expect(started.find("[data-testid=course-progress]").exists()).toBe(true);
    const fresh = await mountSuspended(CourseCard, { props: { course } });
    expect(fresh.find("[data-testid=course-progress]").exists()).toBe(false);
  });
});

describe("ContinueLearning", () => {
  it("links to the lesson's own address with a full page load, and shows title, percent and streak", async () => {
    const href = "/courses/0190a1b2-0000-7000-8000-00000000000c/0190a1b2-0000-7000-8000-000000000009";
    const continueLearning = { courseId: "0190a1b2-0000-7000-8000-00000000000c", title: "Intro", coverUrl: null, lessonId: "l9", href, percentDone: 50 };
    const summary = { ...base, points: { totalPoints: 5, currentStreak: 1 }, continueLearning };
    const wrapper = await mountSuspended(ContinueLearning, { props: { summary } });
    expect(wrapper.get("[data-testid=continue-learning-link]").attributes("href")).toBe(href);
    expect(wrapper.get("[data-testid=continue-learning-title]").text()).toBe("Intro");
    expect(wrapper.get("[data-testid=continue-learning-percent]").text()).toBe("50% done");
    expect(wrapper.get("[data-testid=home-streak]").text()).toContain("1 day");
  });

  it("shows only the streak when nothing is in progress, and nothing when there is neither", async () => {
    const streakOnly = await mountSuspended(ContinueLearning, { props: { summary: base } });
    expect(streakOnly.find("[data-testid=continue-learning-link]").exists()).toBe(false);
    expect(streakOnly.find("[data-testid=home-streak]").exists()).toBe(true);
    const nothing = await mountSuspended(ContinueLearning, { props: { summary: { ...base, points: null } } });
    expect(nothing.find("[data-testid=continue-learning]").exists()).toBe(false);
  });
});

describe("CourseProgress", () => {
  it("shows lessons done and the exam state", async () => {
    const progress = { courseId: "0190a1b2-0000-7000-8000-00000000000c", lessonCount: 2, completedCount: 2, completedLessonIds: ["l1", "l2"], percentDone: 100, examEnabled: true, examStatus: "ready" as const, certificate: null, continueLessonId: "l2" };
    const wrapper = await mountSuspended(CourseProgress, { props: { progress } });
    expect(wrapper.get("[data-testid=course-progress-count]").text()).toBe("2 of 2 lessons done");
    expect(wrapper.get("[data-testid=course-progress-exam]").text()).toBe("Ready");
    expect(wrapper.find("[data-testid=course-progress-certificate]").exists()).toBe(false);
  });

  it("shows a Certificate row instead of the exam for a course with the exam off", async () => {
    const progress = {
      courseId: "0190a1b2-0000-7000-8000-00000000000c",
      lessonCount: 2,
      completedCount: 1,
      completedLessonIds: ["l1"],
      percentDone: 50,
      examEnabled: false,
      examStatus: null,
      certificate: { state: "locked" as const, certificateId: null },
      continueLessonId: "l2",
    };
    const wrapper = await mountSuspended(CourseProgress, { props: { progress } });
    expect(wrapper.find("[data-testid=course-progress-exam]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=course-progress-certificate]").text()).toBe("Locked");
    await wrapper.setProps({ progress: { ...progress, certificate: { state: "issued" as const, certificateId: "abc" } } });
    expect(wrapper.get("[data-testid=course-progress-certificate]").text()).toBe("Earned");
  });
});

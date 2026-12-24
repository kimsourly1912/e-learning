import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CoursePage from "~/pages/courses/[courseId]/index.vue";
import { setSignedIn } from "~/features/auth";

// The course page by account: an admin gets "Manage in admin" where a learner gets "Report this course", on their own
// course too, and only once the signed-in summary has answered, so the cached HTML stays the visitor's.

const COURSE_ID = "44444444-4444-4444-8444-444444444444";
const rpc = vi.hoisted(() => ({ me: { summary: vi.fn() }, course: { getPublic: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
vi.mock("~/features/auth/utils/auth-client", () => ({ authClient: { getSession: vi.fn(async () => ({ data: { user: { emailVerified: true } }, error: null })) } }));
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));

const course = {
  id: COURSE_ID, title: "SQL basics", summary: "", description: "", coverUrl: null, category: { name: "Data", slug: "data" },
  authorName: "Dara", lessonCount: 0, estimatedSeconds: 0, firstLessonId: null, examEnabled: false, sections: [],
};

interface SummaryOptions {
  isAdmin?: boolean;
  owns?: boolean;
}

function summary(options: SummaryOptions = {}) {
  const { isAdmin = false, owns = false } = options;
  return {
    signedIn: true, isAuthor: owns, isAdmin, applicationsOpen: false, applicationStatus: "none", reapplyAt: null,
    profile: null, points: null, continueLearning: null, courses: [], ownedCourseIds: owns ? [COURSE_ID] : [],
  };
}

const manage = "[data-testid=manage-in-admin]";
const report = "[data-testid=report-course]";

beforeEach(() => {
  vi.resetAllMocks();
  useState("me:summary").value = { status: "idle", summary: null, courses: {} };
  clearNuxtData();
  setSignedIn(true);
  rpc.course.getPublic.mockResolvedValue(course);
});

async function open() {
  const wrapper = await mountSuspended(CoursePage, { route: `/courses/${COURSE_ID}` });
  await flushPromises();
  return wrapper;
}

describe("course page, by account", () => {
  it("offers a visitor neither", async () => {
    setSignedIn(false);
    rpc.me.summary.mockResolvedValue({ signedIn: false });
    const wrapper = await open();
    expect(wrapper.find(manage).exists()).toBe(false);
    expect(wrapper.find(report).exists()).toBe(false);
    wrapper.unmount();
  });

  it("offers a learner the report and no admin link", async () => {
    rpc.me.summary.mockResolvedValue(summary());
    const wrapper = await open();
    await vi.waitFor(() => expect(wrapper.find(report).exists()).toBe(true));
    expect(wrapper.find(manage).exists()).toBe(false);
    wrapper.unmount();
  });

  it.each([["an admin", false], ["an admin who owns the course", true]] as const)("sends %s to the admin's list instead", async (_name, owns) => {
    rpc.me.summary.mockResolvedValue(summary({ isAdmin: true, owns }));
    const wrapper = await open();
    expect(wrapper.get(manage).attributes("href")).toBe(`/admin/courses?courseId=${COURSE_ID}`);
    expect(wrapper.find(report).exists()).toBe(false);
    wrapper.unmount();
  });

  it("shows neither until the summary answers", async () => {
    rpc.me.summary.mockReturnValue(new Promise(() => {}));
    const wrapper = await open();
    expect(wrapper.find(manage).exists()).toBe(false);
    expect(wrapper.find(report).exists()).toBe(false);
    wrapper.unmount();
  });
});

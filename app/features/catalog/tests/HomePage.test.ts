import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "~/features/catalog/components/HomePage.vue";
import { setSignedIn } from "~/features/auth";

// The learner's card and streak on home, and none of them for an admin account (decision 0084).

const rpc = vi.hoisted(() => ({ me: { summary: vi.fn() }, catalog: { list: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const learner = {
  signedIn: true as const,
  isAuthor: false,
  isAdmin: false,
  applicationsOpen: false,
  applicationStatus: "none" as const,
  reapplyAt: null,
  profile: { nickname: "Learner1", avatarId: "owl" as const },
  points: { totalPoints: 30, currentStreak: 1 },
  continueLearning: {
    courseId: "0190a1b2-0000-7000-8000-00000000000c",
    title: "Intro",
    coverUrl: null,
    lessonId: "l1",
    href: "/courses/0190a1b2-0000-7000-8000-00000000000c",
    percentDone: 50,
  },
  courses: [],
  ownedCourseIds: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  useState("me:summary").value = { status: "idle", summary: null, courses: {} };
  clearNuxtData();
  setSignedIn(true);
  rpc.catalog.list.mockResolvedValue({ categories: [], courses: [] });
});

async function openHome() {
  const wrapper = await mountSuspended(HomePage);
  await flushPromises();
  return wrapper;
}

const card = "[data-testid=continue-learning]";
const hero = "[data-testid=home-hero-image]";

describe("home, by account", () => {
  it("shows a learner the card and the streak in the picture's place", async () => {
    rpc.me.summary.mockResolvedValue(learner);
    const wrapper = await openHome();
    expect(wrapper.find(card).exists()).toBe(true);
    expect(wrapper.find("[data-testid=home-streak]").exists()).toBe(true);
    expect(wrapper.find(hero).exists()).toBe(false);
  });

  it("shows an admin the picture, with no card and no streak", async () => {
    rpc.me.summary.mockResolvedValue({ ...learner, isAdmin: true });
    const wrapper = await openHome();
    expect(wrapper.find(card).exists()).toBe(false);
    expect(wrapper.find("[data-testid=home-streak]").exists()).toBe(false);
    expect(wrapper.find(hero).exists()).toBe(true);
  });

  it("shows the picture alone when the summary fails", async () => {
    rpc.me.summary.mockRejectedValue(new Error("boom"));
    const wrapper = await openHome();
    expect(wrapper.find(card).exists()).toBe(false);
    expect(wrapper.find(hero).exists()).toBe(true);
  });
});

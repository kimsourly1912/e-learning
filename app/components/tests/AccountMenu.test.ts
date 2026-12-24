import { mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { UDropdownMenu } from "#components";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import AccountMenu from "~/components/AccountMenu.vue";
import type { MeSummaryView } from "#shared/contracts/me";

enableAutoUnmount(afterEach);

const base: Extract<MeSummaryView, { signedIn: true }> = {
  signedIn: true,
  isAuthor: false,
  isAdmin: false,
  applicationsOpen: false,
  applicationStatus: "none",
  reapplyAt: null,
  profile: { nickname: "Learner1", avatarId: "owl" },
  points: null,
  continueLearning: null,
  courses: [],
  ownedCourseIds: [],
};

interface Answer {
  status: "loading" | "ready" | "failed";
  summary?: typeof base | null;
  switching?: boolean;
}

function answer(options: Answer) {
  const { status, summary = null, switching } = options;
  useState("me:summary").value = { status, summary, courses: {}, switching };
}

beforeEach(() => {
  document.documentElement.classList.remove("can-apply");
  answer({ status: "loading" });
});

const open = async (area?: "author" | "admin") => {
  const wrapper = await mountSuspended(AccountMenu, { props: { area }, attachTo: document.body });
  await wrapper.get("[data-testid=account-menu]").trigger("click");
  await flushPromises();
  return wrapper;
};
const texts = (selector: string) => [...document.body.querySelectorAll(selector)].map((item) => item.textContent?.trim());
const items = () => texts("[role=menuitem]");
const nicknameLabel = () => texts("[data-slot=label]");

describe("AccountMenu", () => {
  it.each([
    ["a learner", {}, ["Settings", "Sign out"]],
    ["a learner who may apply", { applicationsOpen: true }, ["Settings", "Become an author", "Sign out"]],
    ["a learner whose request waits", { applicationsOpen: true, applicationStatus: "pending" }, ["Settings", "Sign out"]],
    ["a rejected learner", { applicationsOpen: true, applicationStatus: "rejected" }, ["Settings", "Become an author", "Sign out"]],
    ["an author", { applicationsOpen: true, isAuthor: true }, ["Settings", "Sign out"]],
    ["an admin", { applicationsOpen: true, isAdmin: true }, ["Settings", "Sign out"]],
  ] as const)("gives %s its items, under the nickname", async (_who, change, expected) => {
    answer({ status: "ready", summary: { ...base, ...change } });
    await open();
    expect(items()).toEqual([...expected]);
    expect(nicknameLabel()).toEqual(["Learner1"]);
    // A line before Sign out: its own group.
    expect(texts("[role=group]").at(-1)).toBe("Sign out");
  });

  it("leaves the nickname out when there is none", async () => {
    answer({ status: "ready", summary: { ...base, profile: null } });
    await open();
    expect(nicknameLabel()).toEqual([]);
    expect(items()).toEqual(["Settings", "Sign out"]);
  });

  it("loads Become an author as a full page, for its own CSP", async () => {
    answer({ status: "ready", summary: { ...base, applicationsOpen: true } });
    const wrapper = await open();
    const { items: all } = wrapper.getComponent(UDropdownMenu).props() as { items: { label: string; to?: string; external?: boolean }[][] };
    expect(all.flat().find((item) => item.label === "Become an author")).toMatchObject({ to: "/become-an-author", external: true });
  });

  it.each(["author", "admin"] as const)("does not offer to apply in the %s area", async (area) => {
    answer({ status: "ready", summary: { ...base, applicationsOpen: true } });
    await open(area);
    expect(items()).toEqual(["Settings", "Sign out"]);
  });

  it.each([
    ["with the can-apply hint", true, false, ["Settings", "Become an author", "Sign out"]],
    ["with no hint", false, false, ["Settings", "Sign out"]],
    ["right after a sign-in, when the hint is the previous account's", true, true, ["Settings", "Sign out"]],
  ] as const)("before the answer, %s", async (_case, hinted, switching, expected) => {
    document.documentElement.classList.toggle("can-apply", hinted);
    answer({ status: "loading", switching });
    await open();
    expect(items()).toEqual([...expected]);
    expect(nicknameLabel()).toEqual([]);
  });

  it.each([
    ["the avatar once known", { status: "ready", summary: base }, "[data-testid=header-avatar]"],
    ["a skeleton while the answer is on its way", { status: "loading" }, "[data-testid=header-avatar-pending]"],
    ["a user icon when there is no avatar", { status: "ready", summary: { ...base, profile: null } }, ".iconify"],
    ["a user icon after a failed call", { status: "failed" }, ".iconify"],
  ] as const)("shows %s, in a 32px button named Account", async (_case, state, shown) => {
    answer(state);
    const wrapper = await mountSuspended(AccountMenu);
    const button = wrapper.get("[data-testid=account-menu]");
    expect(button.attributes("aria-label")).toBe("Account");
    expect(button.classes()).toContain("size-8");
    expect(button.find(shown).exists()).toBe(true);
  });
});

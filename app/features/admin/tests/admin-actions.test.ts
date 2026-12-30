import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminCourseItem, AdminUserItem, AdminUserView } from "#shared/contracts/admin";
import { PageTabs, UBadge } from "#components";
import { setSignedIn } from "~/features/auth";
import AdminCoursesPage from "~/features/admin/components/AdminCoursesPage.vue";
import AdminUserPage from "~/features/admin/components/AdminUserPage.vue";
import AdminUsersPage from "~/features/admin/components/AdminUsersPage.vue";

// M28: the admin's lists of accounts and courses, one account, and the reason dialog every action goes through.

const rpc = vi.hoisted(() => ({
  admin: {
    user: { list: vi.fn(), get: vi.fn(), suspend: vi.fn(), unsuspend: vi.fn() },
    author: { revoke: vi.fn(), restore: vi.fn() },
    course: { list: vi.fn(), takeDown: vi.fn(), restore: vi.fn() },
  },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

enableAutoUnmount(afterEach);

const failure = (code: string, status: number) => new ORPCError(code, { status });

const item: AdminUserItem = {
  id: "user-1",
  email: "dara@example.com",
  nickname: "Dara",
  publicName: "Dara Teaches",
  isAdmin: false,
  authorStatus: "active",
  suspendedAt: null,
  createdAt: Date.UTC(2026, 11, 1),
  courseCount: 2,
};
const account: AdminUserView = { ...item, suspendedReason: null, authorRevokedReason: null, applications: [], openReports: [] };

const course: AdminCourseItem = {
  id: "0190a1b2-0000-7000-8000-000000000001",
  title: "SQL basics",
  ownerId: "user-1",
  ownerName: "Dara Teaches",
  state: "published",
  takenDown: null,
  learners: 3,
  version: 4,
};
const down: AdminCourseItem = { ...course, state: "takenDown", takenDown: { at: Date.UTC(2026, 11, 20), reason: "Copied" }, version: 5 };

const userList = (users: AdminUserItem[]) => ({ users, page: 1, pageCount: 1, total: users.length });
const courseList = (courses: AdminCourseItem[]) => {
  const inState = (state: AdminCourseItem["state"]) => courses.filter((row) => row.state === state).length;
  const counts = { published: inState("published"), unpublished: inState("unpublished"), takenDown: inState("takenDown"), hidden: inState("hidden") };
  return { courses, page: 1, pageCount: 1, total: courses.length, counts };
};

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = "";
  localStorage.removeItem("admin:course-view");
  setSignedIn(true);
  rpc.admin.user.list.mockResolvedValue(userList([item]));
  rpc.admin.user.get.mockResolvedValue(account);
  rpc.admin.course.list.mockResolvedValue(courseList([course]));
});

interface OpenOptions {
  component: Parameters<typeof mountSuspended>[0];
  route: string;
}

async function open(options: OpenOptions) {
  const { component, route } = options;
  const wrapper = await mountSuspended(component, { route, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

const openAccount = () => open({ component: AdminUserPage, route: "/admin/users/user-1" });
const openCourses = (query = "") => open({ component: AdminCoursesPage, route: `/admin/courses${query}` });

const inBody = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid=${testId}]`);

/** A lift or a restore asks for no reason (decision 0085). */
async function confirmWithoutReason() {
  expect(document.body.querySelector("textarea")).toBeNull();
  document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}

async function sendReason(reason: string) {
  const box = document.body.querySelector("textarea")!;
  box.value = reason;
  box.dispatchEvent(new Event("input"));
  await flushPromises();
  document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();
}

describe("AdminUsersPage", () => {
  it("asks for the search, filter and page in the address, and shows the roles", async () => {
    rpc.admin.user.list.mockResolvedValue(userList([{ ...item, suspendedAt: 1 }]));
    const wrapper = await open({ component: AdminUsersPage, route: "/admin/users?q=dara&filter=suspended&page=2" });
    expect(rpc.admin.user.list).toHaveBeenLastCalledWith({ page: 2, search: "dara", filter: "suspended" });
    const row = wrapper.get("[data-testid=user-directory] [data-testid=user-row]");
    const link = row.get("a[href='/admin/users/user-1']");
    for (const text of ["dara@example.com", "Dara Teaches · Dara", "Suspended", "Author"]) expect(link.text()).toContain(text);
    expect(link.text()).not.toContain("1 Dec 2026");
  });

  it("starts again at page 1 when the filter changes, keeping the search", async () => {
    const wrapper = await open({ component: AdminUsersPage, route: "/admin/users?q=dara&page=2" });
    wrapper.findComponent(PageTabs).vm.$emit("update:modelValue", "admin");
    await vi.waitFor(() => expect(rpc.admin.user.list).toHaveBeenLastCalledWith({ page: 1, search: "dara", filter: "admin" }));
    expect(useRouter().currentRoute.value.query).toEqual({ q: "dara", filter: "admin" });
  });

  it.each([
    ["", "No accounts yet."],
    ["?q=zz", "No account matches “zz”."],
    ["?filter=suspended", "No suspended account now."],
    ["?q=zz&filter=admin", "No admin matches “zz”."],
  ])("says so when the list is empty (%s)", async (query, text) => {
    rpc.admin.user.list.mockResolvedValue(userList([]));
    const wrapper = await open({ component: AdminUsersPage, route: `/admin/users${query}` });
    expect(wrapper.get("[data-testid=user-empty]").text()).toBe(text);
  });

  it("shows only the message to someone who isn't an admin", async () => {
    rpc.admin.user.list.mockRejectedValue(failure("FORBIDDEN", 403));
    const wrapper = await open({ component: AdminUsersPage, route: "/admin/users" });
    expect(wrapper.get("[data-testid=admin-only]").text()).toContain("This page is for admins only.");
    expect(wrapper.find("[data-testid=user-directory]").exists()).toBe(false);
    expect(wrapper.findComponent(PageTabs).exists()).toBe(false);
  });

  it("leads back from a page past the end, keeping the filter", async () => {
    rpc.admin.user.list.mockResolvedValue({ ...userList([]), page: 4 });
    const wrapper = await open({ component: AdminUsersPage, route: "/admin/users?filter=admin&page=4" });
    expect(wrapper.get("[data-testid=user-empty]").text()).toBe("Nothing on this page.");
    expect(wrapper.get("[data-testid=first-page]").attributes("href")).toBe("/admin/users?filter=admin");
  });

  it("drops the rows of another filter when the new one fails, and Try again reads it", async () => {
    rpc.admin.user.list.mockResolvedValue(userList([item]));
    const wrapper = await open({ component: AdminUsersPage, route: "/admin/users" });
    rpc.admin.user.list.mockRejectedValueOnce(failure("INTERNAL_SERVER_ERROR", 500));
    wrapper.findComponent(PageTabs).vm.$emit("update:modelValue", "suspended");
    await vi.waitFor(() => expect(wrapper.text()).toContain("Something went wrong."));
    expect(wrapper.find("[data-testid=user-row]").exists()).toBe(false);
    await wrapper.findAll("button").find((button) => button.text() === "Try again")!.trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=user-row]").exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Something went wrong.");
  });

  it("names an account with no nickname or role in words", async () => {
    rpc.admin.user.list.mockResolvedValue(userList([{ ...item, nickname: null, publicName: null, authorStatus: "none" }]));
    const row = (await open({ component: AdminUsersPage, route: "/admin/users" })).get("[data-testid=user-row]").text();
    expect(row).toContain("No nickname yet");
    expect(row).toContain("Learner");
  });
});

describe("AdminUserPage", () => {
  it.each([
    ["an active author", {}, ["suspend", "revoke"]],
    ["a learner", { authorStatus: "none" }, ["suspend"]],
    ["a suspended, revoked author", { suspendedAt: 1, authorStatus: "revoked" }, ["unsuspend", "restore"]],
    ["an admin", { isAdmin: true }, []],
  ] as const)("offers what fits %s", async (_name, state, expected) => {
    rpc.admin.user.get.mockResolvedValue({ ...account, ...state });
    const wrapper = await openAccount();
    const offered = wrapper.findAll("[data-testid^=action-]").map((button) => button.attributes("data-testid")!.replace("action-", ""));
    expect(offered).toEqual(expected);
    expect(wrapper.find("[data-testid=admin-account]").exists()).toBe("isAdmin" in state);
  });

  it("shows the reasons", async () => {
    rpc.admin.user.get.mockResolvedValue({ ...account, suspendedAt: 1, suspendedReason: "Spam", authorRevokedReason: "Copied work" });
    const wrapper = await openAccount();
    expect(wrapper.get("[data-testid=suspended-reason]").text()).toContain("Spam");
    expect(wrapper.get("[data-testid=revoked-reason]").text()).toContain("Copied work");
  });

  it("needs a reason, then suspends and shows the returned account", async () => {
    rpc.admin.user.suspend.mockResolvedValue({ ...account, suspendedAt: 1, suspendedReason: "Spam" });
    const wrapper = await openAccount();
    await wrapper.get("[data-testid=action-suspend]").trigger("click");
    await flushPromises();
    expect(document.body.textContent).toContain("They are signed out everywhere and can't sign in.");

    await sendReason("   ");
    expect(rpc.admin.user.suspend).not.toHaveBeenCalled();
    await sendReason("x".repeat(501));
    expect(rpc.admin.user.suspend).not.toHaveBeenCalled();

    await sendReason("Spam");
    expect(rpc.admin.user.suspend).toHaveBeenCalledWith({ userId: "user-1", reason: "Spam" });
    expect(document.body.querySelector("textarea")).toBeNull();
    expect(wrapper.get("[data-testid=user-badges]").text()).toContain("Suspended");
    expect(wrapper.find("[data-testid=action-unsuspend]").exists()).toBe(true);
  });

  it("lifts a suspension and restores an author without asking for a reason", async () => {
    const closed = { ...account, suspendedAt: 1, authorStatus: "revoked" };
    rpc.admin.user.get.mockResolvedValue(closed);
    rpc.admin.user.unsuspend.mockResolvedValue({ ...closed, suspendedAt: null });
    rpc.admin.author.restore.mockResolvedValue(account);
    const wrapper = await openAccount();
    await wrapper.get("[data-testid=action-unsuspend]").trigger("click");
    await flushPromises();
    await confirmWithoutReason();
    expect(rpc.admin.user.unsuspend).toHaveBeenCalledWith({ userId: "user-1" });
    await wrapper.get("[data-testid=action-restore]").trigger("click");
    await flushPromises();
    await confirmWithoutReason();
    expect(rpc.admin.author.restore).toHaveBeenCalledWith({ userId: "user-1" });
  });

  it("keeps the reason and links to signing in again, coming back here, when the sign-in is too old", async () => {
    rpc.admin.author.revoke.mockRejectedValue(failure("REAUTH_REQUIRED", 403));
    const wrapper = await openAccount();
    await wrapper.get("[data-testid=action-revoke]").trigger("click");
    await flushPromises();
    await sendReason("Copied work");
    expect(inBody("action-problem")!.textContent).toContain("Sign in again to do this.");
    const href = inBody("action-sign-in")!.getAttribute("href")!;
    expect(href).toBe("/sign-in?returnTo=/admin/users/user-1&reauth=1");
    expect(document.body.querySelector("textarea")!.value).toBe("Copied work");
  });

  it("reads the account again when someone else got there first", async () => {
    rpc.admin.user.suspend.mockRejectedValue(failure("INVALID_STATE", 409));
    const wrapper = await openAccount();
    await wrapper.get("[data-testid=action-suspend]").trigger("click");
    await flushPromises();
    rpc.admin.user.get.mockResolvedValue({ ...account, suspendedAt: 1 });
    await sendReason("Spam");
    expect(rpc.admin.user.get).toHaveBeenCalledTimes(2);
    expect(inBody("action-problem")!.textContent).toContain("Someone already changed this.");
    expect(document.body.querySelector("textarea")!.value).toBe("Spam");
    expect(wrapper.find("[data-testid=action-unsuspend]").exists()).toBe(true);
  });

  it("says when the account is gone", async () => {
    rpc.admin.user.get.mockRejectedValue(failure("USER_NOT_FOUND", 404));
    const wrapper = await openAccount();
    expect(wrapper.get("[data-testid=user-problem]").text()).toContain("This account no longer exists.");
    expect(wrapper.get("[data-testid=user-problem] a").attributes("href")).toBe("/admin/users");
  });

  it("offers Try again when the account couldn't be read", async () => {
    rpc.admin.user.get.mockRejectedValueOnce(failure("INTERNAL_SERVER_ERROR", 500));
    const wrapper = await openAccount();
    await wrapper.get("[data-testid=user-problem] button").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=user-problem]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=user-badges]").exists()).toBe(true);
  });
});

describe("the courses on an account's page", () => {
  it("lists them with status and learners, and links each and all of them", async () => {
    rpc.admin.course.list.mockResolvedValue(courseList([down]));
    const wrapper = await openAccount();
    expect(rpc.admin.course.list).toHaveBeenCalledWith({ page: 1, search: "", ownerId: "user-1" });
    const row = wrapper.get("[data-testid=account-course]");
    for (const text of ["SQL basics", "taken down", "3 learners"]) expect(row.text()).toContain(text);
    expect(row.text()).not.toContain("published");
    expect(row.get("a").attributes("href")).toBe(`/admin/courses?courseId=${course.id}`);
    expect(wrapper.get("[data-testid=their-courses]").attributes("href")).toBe("/admin/courses?ownerId=user-1");
    expect(wrapper.get("[data-testid=account-courses]").text()).toContain("Drafts don't show here");
  });

  it("is left out for an account with no courses, without asking", async () => {
    rpc.admin.user.get.mockResolvedValue({ ...account, courseCount: 0 });
    const wrapper = await openAccount();
    expect(wrapper.find("[data-testid=account-courses]").exists()).toBe(false);
    expect(rpc.admin.course.list).not.toHaveBeenCalled();
  });

  it("keeps the rest of the page when it fails", async () => {
    rpc.admin.course.list.mockRejectedValue(failure("INTERNAL_SERVER_ERROR", 500));
    const wrapper = await openAccount();
    expect(wrapper.get("[data-testid=account-courses]").text()).toContain("Something went wrong.");
    expect(wrapper.find("[data-testid=action-suspend]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=their-activity]").exists()).toBe(true);
  });
});

describe("AdminCoursesPage", () => {
  type Wrapper = Awaited<ReturnType<typeof openCourses>>;
  async function openMenu(wrapper: Wrapper) {
    await wrapper.get("[data-testid=course-menu]").trigger("click");
    await vi.waitFor(() => expect(document.body.querySelector("[role=menuitem]")).not.toBeNull());
    return [...document.body.querySelectorAll<HTMLElement>("[role=menuitem]")];
  }
  async function pickTakeDown(wrapper: Wrapper) {
    (await openMenu(wrapper)).find((item) => item.textContent?.trim() === "Take down")!.click();
    await vi.waitFor(() => expect(document.body.querySelector("textarea")).not.toBeNull());
  }
  const badges = (wrapper: Wrapper) => (wrapper.findComponent(PageTabs).props() as { items: { badge?: number }[] }).items.map((tab) => tab.badge);

  it("offers a taken-down course its history only, beside Restore", async () => {
    rpc.admin.course.list.mockResolvedValue(courseList([down]));
    const items = await openMenu(await openCourses());
    expect(items.map((item) => item.textContent?.trim())).toEqual(["History"]);
    expect(items[0]!.getAttribute("href")).toBe(`/admin/audit?targetId=${course.id}`);
  });

  it("shows cards or a list, and keeps the choice in this browser, not in the address", async () => {
    rpc.admin.course.list.mockResolvedValue(courseList([down]));
    rpc.admin.course.restore.mockResolvedValue({ ...course, version: 6 });
    const wrapper = await openCourses("?q=sql");
    const pressed = (page: Wrapper) => page.findAll("[data-testid^=course-view-][aria-pressed=true]").map((button) => button.attributes("data-testid"));
    expect(pressed(wrapper)).toEqual(["course-view-grid"]);
    await wrapper.get("[data-testid=course-view-list]").trigger("click");
    expect(useRouter().currentRoute.value.query).toEqual({ q: "sql" });
    expect(rpc.admin.course.list).toHaveBeenCalledOnce();

    const again = await openCourses();
    expect(pressed(again)).toEqual(["course-view-list"]);
    // The list says and does what the cards do.
    const row = again.get("[data-testid=course-row]");
    for (const text of ["SQL basics", "taken down", "Dara Teaches", "3 learners", "20 Dec 2026", "Copied"]) expect(row.text()).toContain(text);
    await row.get("[data-testid=course-restore]").trigger("click");
    await flushPromises();
    await confirmWithoutReason();
    expect(again.find("[data-testid=open-course]").exists()).toBe(true);
    await pickTakeDown(again);
  });

  it("drops the rows of another status when the new one fails", async () => {
    const wrapper = await openCourses();
    rpc.admin.course.list.mockRejectedValueOnce(failure("INTERNAL_SERVER_ERROR", 500));
    wrapper.findComponent(PageTabs).vm.$emit("update:modelValue", "hidden");
    await vi.waitFor(() => expect(wrapper.text()).toContain("Something went wrong."));
    expect(wrapper.find("[data-testid=course-row]").exists()).toBe(false);
  });

  it.each([
    ["", "No courses yet."],
    ["?q=zz", "No course matches “zz”."],
    ["?state=takenDown", "No taken-down course now."],
    ["?q=zz&state=hidden", "No hidden course matches “zz”."],
  ])("says what is empty (%s)", async (query, text) => {
    rpc.admin.course.list.mockResolvedValue(courseList([]));
    expect((await openCourses(query)).get("[data-testid=course-empty]").text()).toContain(text);
  });

  it("asks for what the address says, and links the owner", async () => {
    const wrapper = await openCourses("?q=sql&state=unpublished&ownerId=user-1&page=2");
    expect(rpc.admin.course.list).toHaveBeenLastCalledWith({ page: 2, search: "sql", state: "unpublished", ownerId: "user-1" });
    expect(wrapper.get("[data-testid=owner-filter]").text()).toContain("Courses of Dara Teaches.");
    expect(wrapper.get("[data-testid=course-owner]").attributes("href")).toBe("/admin/users/user-1");
  });

  it.each([
    ["published", "published", null],
    ["unpublished", "unpublished", null],
    ["takenDown", "taken down", null],
    ["hidden", "hidden", "Its author is suspended or revoked."],
  ] as const)("shows one badge for a %s course, and opens only a published one", async (state, label, line) => {
    rpc.admin.course.list.mockResolvedValue(courseList([state === "takenDown" ? down : { ...course, state }]));
    const wrapper = await openCourses();
    const row = wrapper.get("[data-testid=course-row]");
    expect(row.findAllComponents(UBadge).map((badge: VueWrapper) => badge.text())).toEqual([label]);
    expect(row.text().includes("Its author is suspended or revoked.")).toBe(line !== null);
    expect(row.find("[data-testid=open-course]").exists()).toBe(state === "published");
  });

  it("opens the public page in a new tab, and names the course for a screen reader", async () => {
    const wrapper = await openCourses();
    const link = wrapper.get("[data-testid=open-course]");
    expect(link.attributes()).toMatchObject({ href: `/courses/${course.id}`, target: "_blank", "aria-label": "Open course “SQL basics” in a new tab" });
  });

  it("shows when and why a course was taken down, the reason as text", async () => {
    rpc.admin.course.list.mockResolvedValue(courseList([{ ...down, takenDown: { at: down.takenDown!.at, reason: "Copied <b>lessons</b>" } }]));
    const wrapper = await openCourses();
    expect(wrapper.get("[data-testid=course-row]").text()).toContain("20 Dec 2026");
    const reason = wrapper.get("[data-testid=takedown-reason]");
    expect(reason.text()).toBe("Copied <b>lessons</b>");
    expect(reason.find("b").exists()).toBe(false);
  });

  it("keeps the status filter in the address, drops a wrong one, and follows Back", async () => {
    const wrapper = await openCourses("?state=nonsense&page=2");
    expect(rpc.admin.course.list).toHaveBeenLastCalledWith({ page: 2, search: "" });
    wrapper.findComponent(PageTabs).vm.$emit("update:modelValue", "hidden");
    await vi.waitFor(() => expect(rpc.admin.course.list).toHaveBeenLastCalledWith({ page: 1, search: "", state: "hidden" }));
    expect(useRouter().currentRoute.value.query).toEqual({ state: "hidden" });
    useRouter().back();
    await vi.waitFor(() => expect(rpc.admin.course.list).toHaveBeenLastCalledWith({ page: 2, search: "" }));
  });

  it("says that drafts never show, on an empty list", async () => {
    rpc.admin.course.list.mockResolvedValue(courseList([]));
    const wrapper = await openCourses();
    expect(wrapper.get("[data-testid=course-empty]").text()).toContain("Drafts never show here");
  });

  it("takes down with the version listed, and shows the returned row", async () => {
    rpc.admin.course.takeDown.mockResolvedValue(down);
    const wrapper = await openCourses();
    await pickTakeDown(wrapper);
    expect(document.body.textContent).toContain("Certificates already given stay valid.");
    await sendReason("Copied");
    expect(rpc.admin.course.takeDown).toHaveBeenCalledWith({ id: course.id, expectedVersion: 4, reason: "Copied" });
    expect(wrapper.get("[data-testid=taken-down]").text()).toBe("taken down");
    expect(wrapper.get("[data-testid=takedown-reason]").text()).toBe("Copied");
    expect(wrapper.find("[data-testid=open-course]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=course-restore]").exists()).toBe(true);
    // The tabs: All, Published, Unpublished, Taken down, Hidden.
    expect(badges(wrapper)).toEqual([1, 0, 0, 1, 0]);
  });

  it("restores a taken-down course", async () => {
    rpc.admin.course.list.mockResolvedValue(courseList([down]));
    rpc.admin.course.restore.mockResolvedValue({ ...course, version: 6 });
    const wrapper = await openCourses();
    await wrapper.get("[data-testid=course-restore]").trigger("click");
    await flushPromises();
    await confirmWithoutReason();
    expect(rpc.admin.course.restore).toHaveBeenCalledWith({ id: course.id, expectedVersion: 5 });
    expect(wrapper.find("[data-testid=taken-down]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=open-course]").exists()).toBe(true);
  });

  it("after a stale version reads the list again and sends the new version on the next try", async () => {
    rpc.admin.course.takeDown.mockRejectedValueOnce(failure("VERSION_CONFLICT", 409)).mockResolvedValue(down);
    const wrapper = await openCourses();
    await pickTakeDown(wrapper);
    rpc.admin.course.list.mockResolvedValue(courseList([{ ...course, version: 9 }]));
    await sendReason("Copied");
    expect(inBody("action-problem")!.textContent).toContain("Someone changed this course.");
    await sendReason("Copied");
    expect(rpc.admin.course.takeDown).toHaveBeenLastCalledWith({ id: course.id, expectedVersion: 9, reason: "Copied" });
  });

  it("never turns a takedown into a restore when someone else took the course down", async () => {
    rpc.admin.course.takeDown.mockRejectedValue(failure("INVALID_STATE", 409));
    const wrapper = await openCourses();
    await pickTakeDown(wrapper);
    rpc.admin.course.list.mockResolvedValue(courseList([down]));
    await sendReason("Copied");
    await sendReason("Copied");
    expect(rpc.admin.course.takeDown).toHaveBeenCalledTimes(2);
    expect(rpc.admin.course.restore).not.toHaveBeenCalled();
    expect(inBody("action-confirm")!.textContent).toContain("Take down course");
  });
});

describe("the links to the audit log", () => {
  it("has an activity link per account", async () => {
    const user = await openAccount();
    expect(user.get("[data-testid=their-activity]").attributes("href")).toBe("/admin/audit?actorId=user-1");
  });
});

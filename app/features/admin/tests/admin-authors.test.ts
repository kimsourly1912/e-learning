import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminUserItem } from "#shared/contracts/admin";
import { PageTabs } from "#components";
import { setSignedIn } from "~/features/auth";
import AdminAuthorsPage from "~/features/admin/components/AdminAuthorsPage.vue";

// The Authors page: its two tabs, the list of authors and the form to make one.

const rpc = vi.hoisted(() => ({
  admin: { application: { list: vi.fn() }, user: { list: vi.fn() }, author: { grant: vi.fn(), lookup: vi.fn() } },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

enableAutoUnmount(afterEach);

const author: AdminUserItem = {
  id: "user-1",
  email: "dara@example.com",
  nickname: "Dara",
  publicName: "Dara Teaches",
  isAdmin: false,
  authorStatus: "revoked",
  suspendedAt: null,
  createdAt: Date.UTC(2026, 11, 1),
  courseCount: 2,
};
const authors = { users: [author], page: 1, pageCount: 3, total: 60 };
const requests = { applications: [], page: 1, pageCount: 1, pendingCount: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  rpc.admin.user.list.mockResolvedValue(authors);
  rpc.admin.application.list.mockResolvedValue(requests);
});

async function open(query = "") {
  const wrapper = await mountSuspended(AdminAuthorsPage, { route: `/admin/authors${query}`, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

describe("AdminAuthorsPage", () => {
  it("opens on all authors, revoked ones too, and doesn't ask for requests", async () => {
    const wrapper = await open();
    expect(rpc.admin.user.list).toHaveBeenCalledWith({ page: 1, search: "", filter: "author" });
    expect(rpc.admin.application.list).not.toHaveBeenCalled();
    expect(wrapper.findAll("th[scope=col]").map((cell) => cell.text())).toEqual(["Public name", "Email", "Status", "Courses", "Joined"]);
    const row = wrapper.get("[data-testid=user-row]");
    for (const text of ["dara@example.com", "Revoked author", "2", "1 December 2026"]) expect(row.text()).toContain(text);
    expect(row.get("a").text()).toBe("Dara Teaches");
    expect(row.get("a").attributes("href")).toBe("/admin/users/user-1");
    expect(wrapper.get("[data-testid=user-total]").text()).toBe("60 authors");
    expect(wrapper.find("[data-testid=grant-open]").exists()).toBe(true);
  });

  it("takes the search and the page from the address, and keeps them in the page links", async () => {
    rpc.admin.user.list.mockResolvedValue({ ...authors, page: 2 });
    const wrapper = await open("?q=dara&page=2");
    expect(rpc.admin.user.list).toHaveBeenCalledWith({ page: 2, search: "dara", filter: "author" });
    expect(wrapper.get("[data-testid=page-next]").attributes("href")).toBe("/admin/authors?q=dara&page=3");
  });

  it("changes tab in the address, dropping the search and the page, with only the open list asking", async () => {
    const wrapper = await open("?q=dara&page=2");
    wrapper.findComponent(PageTabs).vm.$emit("update:modelValue", "requests");
    await vi.waitFor(() => expect(rpc.admin.application.list).toHaveBeenCalledWith({ page: 1 }));
    await flushPromises();
    expect(useRouter().currentRoute.value.query).toEqual({ view: "requests" });
    expect(rpc.admin.user.list).toHaveBeenCalledTimes(1);
    expect(wrapper.find("[data-testid=user-table]").exists()).toBe(false);

    wrapper.findComponent(PageTabs).vm.$emit("update:modelValue", "all");
    await vi.waitFor(() => expect(rpc.admin.user.list).toHaveBeenLastCalledWith({ page: 1, search: "", filter: "author" }));
    expect(useRouter().currentRoute.value.query).toEqual({});
  });

  it("shows only the message to someone who isn't an admin", async () => {
    rpc.admin.user.list.mockRejectedValue(new ORPCError("FORBIDDEN", { status: 403 }));
    const wrapper = await open();
    expect(wrapper.get("[data-testid=admin-only]").text()).toContain("This page is for admins only.");
    expect(wrapper.find("[data-testid=user-table]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=grant-open]").exists()).toBe(false);
  });
});

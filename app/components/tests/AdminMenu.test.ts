import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it, vi } from "vitest";
import AdminMenu from "~/components/AdminMenu.vue";
import AdminSubBar from "~/components/AdminSubBar.vue";
import { setSignedIn } from "~/features/auth";

async function mountMenu(path: string) {
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
  return mountSuspended(AdminMenu, { route: path });
}

const PAGES = [
  ["Overview", "/admin"],
  ["Authors", "/admin/authors"],
  ["Courses", "/admin/courses"],
  ["Reports", "/admin/reports"],
  ["Accounts", "/admin/users"],
  ["Categories", "/admin/categories"],
  ["Certificates", "/admin/certificates"],
  ["Audit log", "/admin/audit"],
];

describe("the admin menu", () => {
  it("shows every page, in order", async () => {
    const menu = await mountMenu("/admin");
    expect(menu.findAll("a").map((link) => [link.text(), link.attributes("href")])).toEqual(PAGES);
  });

  it.each([
    ...PAGES.map(([label, path]) => [path, label]),
    ["/admin/users/abc", "Accounts"],
    ["/admin/applications/abc", "Authors"],
  ])("marks one page as current on %s: %s", async (path, label) => {
    const menu = await mountMenu(path!);
    expect(menu.findAll("a[aria-current=page]").map((link) => link.text())).toEqual([label]);
  });
});

describe("the menu button on a small screen", () => {
  it("names the current page, opens the same menu, and closes it when a page is picked", async () => {
    setSignedIn(true);
    const bar = await mountSuspended(AdminSubBar, { route: "/admin/users/abc", attachTo: document.body });
    const button = bar.get("[data-testid=admin-pages]");
    expect(button.text()).toBe("Accounts");
    expect(bar.findComponent(AdminMenu).exists()).toBe(false);

    await button.trigger("click");
    await vi.waitFor(() => expect(bar.findComponent(AdminMenu).exists()).toBe(true));
    expect(bar.getComponent(AdminMenu).findAll("a")).toHaveLength(PAGES.length);

    await bar.getComponent(AdminMenu).get("[data-testid=admin-menu-courses]").trigger("click");
    await vi.waitFor(() => expect(button.attributes("aria-expanded")).toBe("false"));
    await vi.waitFor(() => expect(button.text()).toBe("Courses"));
    bar.unmount();
  });
});

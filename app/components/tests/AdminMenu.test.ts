import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import AdminMenu from "~/components/AdminMenu.vue";
import AdminSubBar from "~/components/AdminSubBar.vue";
import { setSignedIn } from "~/features/auth";

async function mountBoth(path: string) {
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
  return [await mountSuspended(AdminMenu, { route: path }), await mountSuspended(AdminSubBar, { route: path })];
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

describe("the admin menu and the row of tabs", () => {
  it("show the same links, in the same order", async () => {
    for (const view of await mountBoth("/admin")) {
      expect(view.findAll("a").map((link) => [link.text(), link.attributes("href")])).toEqual(PAGES);
    }
  });

  it.each([
    ...PAGES.map(([label, path]) => [path, label]),
    ["/admin/users/abc", "Accounts"],
    ["/admin/applications/abc", "Authors"],
  ])("mark one page as current on %s: %s", async (path, label) => {
    for (const view of await mountBoth(path!)) {
      expect(view.findAll("a[aria-current=page]").map((link) => link.text())).toEqual([label]);
    }
  });
});

// @vitest-environment nuxt
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { beforeEach, describe, expect, it } from "vitest";
import AdminPager from "~/features/admin/components/AdminPager.vue";
import { setSignedIn } from "~/features/auth";

beforeEach(() => setSignedIn(true));

async function open(options: { page: number; pageCount: number }) {
  const { page, pageCount } = options;
  return mountSuspended(AdminPager, { route: `/admin/audit?action=course.publish&page=${page}`, props: { page, pageCount } });
}

describe("AdminPager", () => {
  it("links the first page, the last page and Previous and Next, and keeps the filters", async () => {
    const wrapper = await open({ page: 4, pageCount: 8 });
    const numbers = wrapper.findAll("[data-slot=item]");
    expect(numbers[0]!.attributes("href")).toBe("/admin/audit?action=course.publish");
    expect(numbers.at(-1)!.attributes("href")).toBe("/admin/audit?action=course.publish&page=8");
    expect(wrapper.get("[aria-current=page]").text()).toBe("4");
    expect(wrapper.get("[data-testid=page-previous]").attributes("href")).toBe("/admin/audit?action=course.publish&page=3");
    expect(wrapper.get("[data-testid=page-next]").attributes("href")).toBe("/admin/audit?action=course.publish&page=5");
  });

  it("has no way past either end", async () => {
    expect((await open({ page: 1, pageCount: 2 })).get("[data-testid=page-previous]").attributes("href")).toBeUndefined();
    expect((await open({ page: 2, pageCount: 2 })).get("[data-testid=page-next]").attributes("href")).toBeUndefined();
  });

  it("offers the way back from a page after the last, and nothing for a single page", async () => {
    expect((await open({ page: 9, pageCount: 8 })).get("[data-testid=page-previous]").attributes("href")).toBe("/admin/audit?action=course.publish&page=8");
    expect((await open({ page: 1, pageCount: 1 })).find("[data-testid=pager]").exists()).toBe(false);
  });
});

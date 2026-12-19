import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import AuthorSubBar from "~/components/AuthorSubBar.vue";

async function mountAt(path: string) {
  return mountSuspended(AuthorSubBar, { route: path });
}

async function activeTabs(path: string) {
  const wrapper = await mountAt(path);
  return wrapper.findAll("a[aria-current=page]").map((link) => link.text());
}

describe("AuthorSubBar", () => {
  it("shows the four tabs with their links, and no label", async () => {
    const wrapper = await mountAt("/author");
    expect(wrapper.text()).not.toContain("Author");
    const links = wrapper.findAll("a").map((link) => [link.text(), link.attributes("href")]);
    expect(links).toEqual([["Courses", "/author"], ["Nickname reports", "/author/reports"], ["Stats", "/author/stats"], ["API keys", "/author/api-keys"]]);
  });

  it("marks one tab active; Courses also covers the course editor", async () => {
    expect(await activeTabs("/author")).toEqual(["Courses"]);
    expect(await activeTabs("/author/courses/abc")).toEqual(["Courses"]);
    expect(await activeTabs("/author/reports")).toEqual(["Nickname reports"]);
    expect(await activeTabs("/author/stats")).toEqual(["Stats"]);
    expect(await activeTabs("/author/api-keys")).toEqual(["API keys"]);
  });
});

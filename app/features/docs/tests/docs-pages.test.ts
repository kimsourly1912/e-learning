import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import DocsAiAgentsPage from "~/features/docs/components/DocsAiAgentsPage.vue";
import DocsApiPage from "~/features/docs/components/DocsApiPage.vue";
import DocsAutomationPage from "~/features/docs/components/DocsAutomationPage.vue";
import DocsHomePage from "~/features/docs/components/DocsHomePage.vue";

// The public docs pages as they are drawn: the frame (menu, title, "On this page", Markdown link) around the text.

const PAGES = [
  { name: "/docs", component: DocsHomePage, markdown: "/docs.md", current: "Quick start" },
  { name: "/docs/automation", component: DocsAutomationPage, markdown: "/docs/automation.md", current: "Automation" },
  { name: "/docs/api", component: DocsApiPage, markdown: "/docs/api.md", current: "API reference" },
  { name: "/docs/ai-agents", component: DocsAiAgentsPage, markdown: "/docs/ai-agents.md", current: "AI agents" },
] as const;

describe.each(PAGES)("$name", (page) => {
  async function render() {
    const wrapper = await mountSuspended(page.component, { route: page.name });
    await flushPromises();
    return wrapper;
  }

  it("has one h1, the docs menu with the open page marked, and the Markdown link", async () => {
    const wrapper = await render();
    expect(wrapper.findAll("h1")).toHaveLength(1);
    const links = wrapper.get("nav[aria-label=Docs]").findAll("a");
    expect(links.map((link) => [link.text(), link.attributes("href")])).toEqual([
      ["Quick start", "/docs"],
      ["Automation", "/docs/automation"],
      ["API reference", "/docs/api"],
      ["AI agents", "/docs/ai-agents"],
      ["Course format", "/course-format"],
      ["Lesson format", "/lesson-format"],
    ]);
    expect(links.filter((link) => link.attributes("aria-current") === "page").map((link) => link.text())).toEqual([page.current]);
    expect(wrapper.get("[data-testid=docs-markdown-link]").attributes("href")).toBe(page.markdown);
  });

  it("lists every heading under On this page, and puts the site's address in the text", async () => {
    const wrapper = await render();
    const headings = wrapper.findAll("h2[id], h3[id]").map((heading) => `#${heading.attributes("id")}`);
    expect(headings.length).toBeGreaterThan(5);
    expect(wrapper.get("nav[aria-labelledby=on-this-page]").findAll("a").map((link) => link.attributes("href"))).toEqual(headings);
    expect(wrapper.html()).not.toContain("site.invalid");
    expect(wrapper.html()).toContain(`${useRuntimeConfig().public.siteUrl}/`);
  });
});

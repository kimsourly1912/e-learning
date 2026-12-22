import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { UApp } from "#components";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import LessonFormatPage from "~/pages/lesson-format.vue";
import { manifest } from "~/features/lesson-format/utils/manifest";

// The public format page is built from the manifest the site serves, so it lists every block, field and problem code.

const post = vi.hoisted(() => vi.fn());
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", post);
});

async function open() {
  const Host = defineComponent({ render: () => h(UApp, null, { default: () => h(LessonFormatPage) }) });
  return mountSuspended(Host);
}

describe("/lesson-format", () => {
  it("lists every catalog block, front matter field and problem code of the manifest", async () => {
    const wrapper = await open();
    for (const block of manifest.blocks) expect(wrapper.find(`[data-testid=format-block-${block.id}]`).exists(), block.id).toBe(true);
    for (const field of manifest.frontMatter.fields) expect(wrapper.find(`[data-testid=format-field-${field.name}]`).exists(), field.name).toBe(true);
    for (const problem of manifest.problems) expect(wrapper.find(`[data-testid=format-problem-${problem.code}]`).text()).toContain(problem.fix);
    for (const link of ["/lesson-format/v1.json", "/lesson-format/front-matter.schema.json", "/lesson-format/example.md", "/lesson-format/SKILL.md", "/llms.txt"]) {
      expect(wrapper.find(`a[href="${link}"]`).exists(), link).toBe(true);
    }
  });

  it("marks the slug line as deprecated and ignored, and the other fields as required or optional", async () => {
    const wrapper = await open();
    const slug = wrapper.get("[data-testid=format-field-slug]").text();
    expect(slug).toContain("deprecated");
    expect(slug).toContain("ignored, the site makes the address");
    expect(slug).not.toContain("optional");
    expect(wrapper.get("[data-testid=format-field-title]").text()).toContain("required");
    expect(wrapper.get("[data-testid=format-field-minutes]").text()).toContain("optional");
  });

  it("shows the problems the check answers in a polite live region, and the count past the first 50", async () => {
    post.mockResolvedValue(
      Response.json({
        ok: false,
        format: "lesson/v1",
        lesson: null,
        problems: [{ code: "FIELD_NOT_ALLOWED", element: "front-matter", detail: "author", line: 4 }],
        moreProblems: 3,
      }),
    );
    const wrapper = await open();
    expect(wrapper.get("[data-testid=format-check-result]").attributes("aria-live")).toBe("polite");
    await wrapper.get("[data-testid=format-check-input]").setValue("---\nformat: lesson/v1\ntitle: A\nauthor: Sam\n---\n");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    const result = wrapper.get("[data-testid=format-check-result]");
    expect(result.text()).toContain("FIELD_NOT_ALLOWED");
    expect(result.text()).toContain("line 4");
    expect(result.text()).toContain("4 problems to fix");
    expect(wrapper.get("[data-testid=format-check-more]").text()).toContain("3 more");
  });

  it("asks for a file before calling the check", async () => {
    const wrapper = await open();
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(post).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Paste a lesson file first");
  });
});

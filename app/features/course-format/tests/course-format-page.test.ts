import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { UApp, UFileUpload } from "#components";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import CourseFormatPage from "~/pages/course-format.vue";
import { manifest } from "~/features/course-format/utils/manifest";

// The public course format page is built from the manifest the site serves, so it lists every problem code and limit,
// and its "Check a file" box shows what the public check answers.

const post = vi.hoisted(() => vi.fn());
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", post);
});

async function open() {
  const Host = defineComponent({ render: () => h(UApp, null, { default: () => h(CourseFormatPage) }) });
  return mountSuspended(Host);
}

interface CheckOptions {
  wrapper: Awaited<ReturnType<typeof open>>;
  name?: string;
}

async function check(options: CheckOptions) {
  const { wrapper, name = "course.zip" } = options;
  wrapper.findComponent(UFileUpload).vm.$emit("update:modelValue", new File([new Uint8Array(20)], name, { type: "application/zip" }));
  await flushPromises();
  await wrapper.get("[data-testid=course-check-submit]").trigger("click");
  await flushPromises();
  return wrapper.get("[data-testid=course-check-result]");
}

describe("/course-format", () => {
  it("links the manifest, the schema, the example course and SKILL.md, and shows the example", async () => {
    const wrapper = await open();
    for (const link of ["/course-format/v1.json", "/course-format/course.schema.json", "/course-format/example/course.json", "/lesson-format/SKILL.md", "/llms.txt", "/lesson-format"]) {
      expect(wrapper.find(`a[href="${link}"]`).exists(), link).toBe(true);
    }
    expect(wrapper.get("[data-testid=course-format-example]").text()).toContain('"format": "course/v1"');
  });

  it("opens with the AI way: the message to copy names the site's own /ai.md", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const wrapper = await open();
    expect(wrapper.get("h1").text()).toBe("Make a course with AI");
    const message = `Make a course about <your topic>. Follow ${useRuntimeConfig().public.siteUrl}/ai.md`;
    expect(wrapper.get("[data-testid=guide-code]").text()).toBe(message);
    await wrapper.get("[data-testid=guide-copy]").trigger("click");
    expect(writeText).toHaveBeenCalledWith(message);
  });

  it("gives chat apps a message with the site's own addresses, and says to attach the files when links don't open", async () => {
    const wrapper = await open();
    const chat = wrapper.get("section[aria-labelledby=chat-heading]");
    const site = useRuntimeConfig().public.siteUrl;
    expect(chat.get("[data-testid=guide-code]").text()).toBe(
      `Read ${site}/lesson-format/SKILL.md (the part on whole courses) and ${site}/course-format/v1.json. Then make a course about <your topic> as a .zip file I can download.`,
    );
    expect(chat.text()).toContain("If it can't open the links, download the two files and attach them.");
  });

  it("keeps a short Use an API key section under its old anchor, linked from the top and pointing at the docs", async () => {
    const wrapper = await open();
    expect(wrapper.get("[data-testid=course-format-guide-link]").attributes("href")).toBe("#use-an-api-key");
    const section = wrapper.get("[data-testid=api-key-guide]");
    expect(section.get("h2#use-an-api-key").text()).toBe("Use an API key");
    expect(section.findAll("a").map((link) => link.attributes("href"))).toEqual(["/docs", "/docs/api"]);
  });

  it("lists every problem code with its fix, the three lesson types and the limits", async () => {
    const wrapper = await open();
    for (const problem of manifest.problems) expect(wrapper.get(`[data-testid=course-format-problem-${problem.code}]`).text()).toContain(problem.fix);
    for (const kind of ["document", "video", "quiz"]) expect(wrapper.find(`[data-testid=course-format-lesson-${kind}]`).exists(), kind).toBe(true);
    const limits = wrapper.get("[data-testid=course-format-limits]").text();
    expect(limits).toContain("10 MB");
    expect(limits).toContain("300 files");
    expect(limits).toContain("12,000 pixels on a side and 50 million in all");
    expect(limits).toContain("50 sections and 200 lessons");
  });

  it("keeps the check off until a file is picked, then posts the zip and says what the course holds", async () => {
    post.mockResolvedValue(Response.json({ ok: true, format: "course/v1", course: { title: "Intro to SQL", sections: 2, lessons: 4, questions: 6, images: 3 }, problems: [], ignoredFiles: [] }));
    const wrapper = await open();
    expect(wrapper.get("[data-testid=course-check-submit]").attributes("disabled")).toBeDefined();
    expect(post).not.toHaveBeenCalled();
    const result = await check({ wrapper });
    expect(post).toHaveBeenCalledTimes(1);
    expect(result.attributes("aria-live")).toBe("polite");
    expect(result.text()).toContain("No problems. This file can be imported.");
    expect(result.text()).toContain("Intro to SQL");
    expect(result.text()).toContain("2 sections, 4 lessons, 6 questions, 3 images");
  });

  it("shows the problems by file with their fix, and the count past the first 50", async () => {
    post.mockResolvedValue(
      Response.json({
        ok: false,
        format: "course/v1",
        course: null,
        problems: [
          { code: "FIELD_NOT_ALLOWED", file: "course.json", where: "Section 1 “A”", message: "Section 1 “A”: \"tittle\" isn't a field." },
          { code: "MANIFEST_MISSING", message: "There is no course.json." },
        ],
        moreProblems: 3,
        ignoredFiles: ["notes.txt"],
      }),
    );
    const result = await check({ wrapper: await open() });
    expect(result.text()).toContain("5 problems to fix");
    expect(result.findAll("[data-testid=course-problem-group]")).toHaveLength(2);
    expect(result.text()).toContain("course.json");
    expect(result.text()).toContain("The course file");
    expect(result.text()).toContain("Put course.json at the top");
    expect(result.get("[data-testid=course-problem-more]").text()).toContain("and 3 more");
    // A refused file's "unused" list can name files the check never reached, so it isn't shown.
    expect(result.find("[data-testid=course-check-ignored]").exists()).toBe(false);
    expect(result.text()).not.toMatch(/FIELD_NOT_ALLOWED|MANIFEST_MISSING/);
  });

  it("lists the unused files of a file that passes", async () => {
    post.mockResolvedValue(Response.json({ ok: true, format: "course/v1", course: { title: "Intro", sections: 1, lessons: 1, questions: 0, images: 0 }, problems: [], ignoredFiles: ["notes.txt"], moreIgnoredFiles: 2 }));
    const result = await check({ wrapper: await open() });
    expect(result.get("[data-testid=course-check-ignored]").text()).toContain("3 files are in the zip but not used by the course: notes.txt, and 2 more");
  });

  it("says why when the check refuses", async () => {
    post.mockResolvedValue(new Response("{}", { status: 429 }));
    const result = await check({ wrapper: await open() });
    expect(result.text()).toContain("Too many checks from this connection");
  });

  it("doesn't call the check for a file that isn't a .zip", async () => {
    const result = await check({ wrapper: await open(), name: "course.md" });
    expect(post).not.toHaveBeenCalled();
    expect(result.text()).toContain("not a .zip file");
  });
});

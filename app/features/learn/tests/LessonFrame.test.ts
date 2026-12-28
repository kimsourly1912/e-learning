import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import LessonFrame from "~/features/learn/components/LessonFrame.vue";

const COURSE_ID = "0190a1b2-0000-7000-8000-00000000000c";
const HEADINGS = [{ id: "section-a", level: 2 as const, text: "A" }, { id: "section-b", level: 3 as const, text: "B" }];

interface FrameOptions {
  type?: "video" | "document";
  headings?: typeof HEADINGS;
  mode?: "learner" | "visitor";
  examEnabled?: boolean;
}

function frame(options: FrameOptions = {}) {
  const { type = "document", headings = HEADINGS, mode = "learner", examEnabled = true } = options;
  const lesson = { id: "l1", type, title: "One", durationSeconds: 180, completed: false, needsAccount: false, href: `/learn/${COURSE_ID}/l1` };
  return mountSuspended(LessonFrame, {
    props: {
      courseId: COURSE_ID,
      courseTitle: "SQL",
      lesson,
      headings,
      outline: { examEnabled, sections: [{ title: "Basics", lessons: [lesson] }], mode, completedCount: 0, lessonCount: 1, percentDone: 0 },
      previous: null,
      next: null,
    },
    slots: { default: () => "The text" },
    attachTo: document.body,
  });
}

describe("LessonFrame", () => {
  it("keeps the list of lessons in a dialog that the bar opens, and closes it on a choice", async () => {
    const wrapper = await frame();
    const row = () => document.querySelector<HTMLElement>("[role=dialog] [data-testid=outline-lesson-l1]");
    expect(document.querySelector("[data-testid=lesson-outline]")).toBeNull();
    expect(wrapper.get("[data-testid=open-lessons]").text()).toContain("1 of 1");
    await wrapper.get("[data-testid=open-lessons]").trigger("click");
    await flushPromises();
    expect(row()).not.toBeNull();
    row()!.click();
    await vi.waitFor(() => expect(row()).toBeNull());
    wrapper.unmount();
  });

  it("moves between lessons from the bar, and disables an arrow with nowhere to go", async () => {
    const wrapper = await frame();
    const back = wrapper.get("[data-testid=bar-previous]");
    expect(back.attributes("href")).toBeUndefined();
    expect(back.attributes("disabled")).toBeDefined();
    const next = wrapper.get("[data-testid=bar-next]");
    expect(next.attributes("href")).toBe(`/learn/${COURSE_ID}/exam`);
    expect(next.attributes("aria-label")).toBe("Next: Final exam");
    wrapper.unmount();
  });

  it("has On this page from two headings on a reading", async () => {
    const wrapper = await frame();
    expect(wrapper.findAll("[data-testid=on-this-page] a").map((link) => link.attributes("href"))).toEqual(["#section-a", "#section-b"]);
    wrapper.unmount();
  });

  it("has none for a video, or with one heading", async () => {
    for (const options of [{ type: "video" as const }, { headings: HEADINGS.slice(0, 1) }]) {
      const wrapper = await frame(options);
      expect(wrapper.find("[data-testid=on-this-page]").exists()).toBe(false);
      expect(wrapper.find("[data-testid=on-this-page-button]").exists()).toBe(false);
      wrapper.unmount();
    }
  });

  it("sends a signed-in user from the last lesson to the exam, or to the certificate with the exam off", async () => {
    for (const [examEnabled, title, href] of [[true, "Final exam", `/learn/${COURSE_ID}/exam`], [false, "Certificate", `/courses/${COURSE_ID}`]] as const) {
      const wrapper = await frame({ examEnabled });
      const next = wrapper.get("[data-testid=next-lesson]");
      expect(next.text()).toContain(title);
      expect(next.attributes("href")).toBe(href);
      wrapper.unmount();
    }
  });

  it("offers a visitor no Next after the last lesson", async () => {
    const wrapper = await frame({ mode: "visitor" });
    expect(wrapper.find("[data-testid=next-lesson]").exists()).toBe(false);
    wrapper.unmount();
  });
});

import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import LessonOutline from "~/features/learn/components/LessonOutline.vue";

// M21 part B: the outline ends with "Final exam" when the course has the exam on, "Certificate" (the course page,
// where Get certificate is) when it is off. Visitors see neither.

const { revealInList } = vi.hoisted(() => ({ revealInList: vi.fn() }));
vi.mock("~/features/learn/utils/reveal-in-list", () => ({ revealInList }));

const COURSE_ID = "0190a1b2-0000-7000-8000-00000000000c";

function outline(options: { examEnabled: boolean; mode: "learner" | "visitor" }) {
  return mountSuspended(LessonOutline, {
    props: {
      courseId: COURSE_ID,
      examEnabled: options.examEnabled,
      sections: [{ title: "Basics", lessons: [{ id: "l1", type: "document", title: "One", durationSeconds: 60, completed: false, needsAccount: false, href: `/learn/${COURSE_ID}/l1` }] }],
      currentLessonId: "l1",
      mode: options.mode,
      completedCount: 0,
      lessonCount: 1,
      percentDone: 0,
    },
  });
}

describe("LessonOutline last row", () => {
  it("shows Final exam, linking to the exam page, when the exam is on", async () => {
    const wrapper = await outline({ examEnabled: true, mode: "learner" });
    expect(wrapper.get("[data-testid=outline-exam]").text()).toBe("Final exam");
    expect(wrapper.get("[data-testid=outline-exam]").attributes("href")).toBe(`/learn/${COURSE_ID}/exam`);
    expect(wrapper.find("[data-testid=outline-certificate]").exists()).toBe(false);
  });

  it("shows Certificate, linking to the course page, when the exam is off", async () => {
    const wrapper = await outline({ examEnabled: false, mode: "learner" });
    expect(wrapper.get("[data-testid=outline-certificate]").text()).toBe("Certificate");
    expect(wrapper.get("[data-testid=outline-certificate]").attributes("href")).toBe(`/courses/${COURSE_ID}`);
    expect(wrapper.find("[data-testid=outline-exam]").exists()).toBe(false);
  });

  it("shows neither to a visitor", async () => {
    const wrapper = await outline({ examEnabled: false, mode: "visitor" });
    expect(wrapper.find("[data-testid=outline-certificate]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=outline-exam]").exists()).toBe(false);
  });
});

describe("LessonOutline rows", () => {
  const lesson = (id: string) => ({ id, type: "video" as const, title: id, durationSeconds: 60, completed: false, needsAccount: false, href: `/learn/${COURSE_ID}/${id}` });

  it("brings the current row into view again when the learner's progress line pushes it down", async () => {
    const wrapper = await outline({ examEnabled: true, mode: "visitor" });
    await flushPromises();
    revealInList.mockClear();
    await wrapper.setProps({ mode: "learner" });
    await flushPromises();
    expect(revealInList).toHaveBeenCalledTimes(1);
  });

  it("marks only the current lesson, gives no row a hover background and keeps times readable", async () => {
    const wrapper = await mountSuspended(LessonOutline, {
      props: {
        courseId: COURSE_ID,
        examEnabled: true,
        sections: [{ title: "Basics", lessons: [lesson("l1"), lesson("l2")] }],
        currentLessonId: "l2",
        mode: "learner",
        completedCount: 0,
        lessonCount: 2,
        percentDone: 0,
      },
    });
    const [other, current] = ["l1", "l2"].map((id) => wrapper.get(`[data-testid=outline-lesson-${id}]`));
    expect(current!.classes()).toEqual(expect.arrayContaining(["border-secondary", "bg-elevated", "font-medium"]));
    expect(other!.classes()).not.toContain("bg-elevated");
    expect(other!.classes()).not.toContain("border-secondary");
    for (const row of wrapper.findAll("a")) expect(row.classes().filter((name) => name.startsWith("hover:bg-"))).toEqual([]);
    expect(other!.get("[data-testid=outline-time]").classes()).toContain("text-muted");
    expect(wrapper.html()).not.toContain("text-dimmed");
  });
});

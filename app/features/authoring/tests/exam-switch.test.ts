import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import ExamQuestionPool from "~/features/authoring/components/ExamQuestionPool.vue";

// M21 part B: the exam switch on the author's Final exam tab. The pool bar and questions per try show only while the
// exam is on; a refused switch-on says why in plain words and the switch stays off.

const rpc = vi.hoisted(() => ({
  course: { get: vi.fn(), update: vi.fn() },
  category: { list: vi.fn() },
  question: { examPool: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const toastAdd = vi.hoisted(() => vi.fn());
mockNuxtImport("useToast", () => () => ({ add: toastAdd }));

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

function courseView(overrides: Record<string, unknown> = {}) {
  return {
    id: COURSE_ID,
    slug: "intro",
    title: "Intro",
    summary: "",
    description: "",
    categoryId: "22222222-2222-4222-8222-222222222222",
    accessType: "free",
    status: "published",
    coverUrl: null,
    examEnabled: false,
    examQuestionsPerTry: 20,
    examPoolSize: 12,
    examPoolMinimum: 40,
    publishProblems: [],
    publishedAt: 1,
    version: 2,
    sections: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
  rpc.category.list.mockResolvedValue([]);
});

async function openCourse(overrides: Record<string, unknown> = {}) {
  rpc.course.get.mockResolvedValue(courseView(overrides));
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}?tab=exam` });
  await flushPromises();
  return wrapper;
}

describe("exam switch", () => {
  it("off: hides questions per try and the pool bar, and says the questions are kept", async () => {
    const wrapper = await openCourse({ examEnabled: false });
    expect(wrapper.get("[data-testid=exam-switch]").attributes("aria-checked")).toBe("false");
    expect(wrapper.text()).not.toContain("Questions per try");
    expect(wrapper.find("[data-testid=exam-pool-bar]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=exam-pool-summary]").text()).toContain("12 questions saved");
    expect(wrapper.text()).not.toContain("questions per exam try");
  });

  it("on: shows questions per try and the pool bar", async () => {
    const wrapper = await openCourse({ examEnabled: true, examPoolSize: 40 });
    expect(wrapper.get("[data-testid=exam-switch]").attributes("aria-checked")).toBe("true");
    expect(wrapper.text()).toContain("Questions per try");
    expect(wrapper.find("[data-testid=exam-pool-bar]").exists()).toBe(true);
    expect(wrapper.get("[data-testid=exam-pool-summary]").text()).toContain("40 of at least 40 questions in the pool");
  });

  it("turns the exam on with the saved details and the course version, then shows the exam settings", async () => {
    rpc.course.update.mockResolvedValue(courseView({ examEnabled: true, examPoolSize: 40, version: 3 }));
    const wrapper = await openCourse({ examEnabled: false, examPoolSize: 40 });
    await wrapper.get("[data-testid=exam-switch]").trigger("click");
    await flushPromises();
    expect(rpc.course.update).toHaveBeenCalledWith({
      id: COURSE_ID,
      expectedVersion: 2,
      title: "Intro",
      summary: "",
      description: "",
      categoryId: "22222222-2222-4222-8222-222222222222",
      examEnabled: true,
    });
    expect(wrapper.get("[data-testid=exam-switch]").attributes("aria-checked")).toBe("true");
    expect(wrapper.text()).toContain("Questions per try");
    expect(wrapper.find("[data-testid=exam-switch-error]").exists()).toBe(false);
  });

  it("a refused switch-on says the pool is too small in plain words, and the switch stays off", async () => {
    rpc.course.update.mockRejectedValue(new ORPCError("EXAM_POOL_TOO_SMALL", { status: 409, data: { size: 12, minimum: 40 } }));
    const wrapper = await openCourse({ examEnabled: false });
    await wrapper.get("[data-testid=exam-switch]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=exam-switch-error]").text()).toBe(
      "The exam can't be turned on yet. The pool has 12 questions and needs at least 40. Add 28 more, then try again.",
    );
    expect(wrapper.get("[data-testid=exam-switch]").attributes("aria-checked")).toBe("false");
    expect(wrapper.text()).not.toContain("Questions per try");
  });

  it("turns the exam off without asking for a pool, and clears an earlier refusal", async () => {
    rpc.course.update.mockRejectedValueOnce(new ORPCError("EXAM_POOL_TOO_SMALL", { status: 409, data: { size: 12, minimum: 40 } }));
    const wrapper = await openCourse({ examEnabled: false });
    await wrapper.get("[data-testid=exam-switch]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=exam-switch-error]").exists()).toBe(true);
    rpc.course.update.mockResolvedValueOnce(courseView({ examEnabled: true, version: 3 }));
    await wrapper.get("[data-testid=exam-switch]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=exam-switch-error]").exists()).toBe(false);
    rpc.course.update.mockResolvedValueOnce(courseView({ examEnabled: false, version: 4 }));
    await wrapper.get("[data-testid=exam-switch]").trigger("click");
    await flushPromises();
    expect(rpc.course.update.mock.calls.at(-1)![0]).toMatchObject({ expectedVersion: 3, examEnabled: false });
    expect(wrapper.get("[data-testid=exam-switch]").attributes("aria-checked")).toBe("false");
  });

  it("leaves the pool check out of the publish checklist while the exam is off", async () => {
    const off = await openCourse({ examEnabled: false, status: "draft" });
    expect(off.get("[data-testid=publish-checks]").findAll("li")).toHaveLength(3);
    const on = await openCourse({ examEnabled: true, status: "draft" });
    expect(on.get("[data-testid=publish-checks]").findAll("li")).toHaveLength(4);
  });
});

describe("exam question pool page", () => {
  const pool = { size: 3, minimum: 40, examQuestionsPerTry: 20, minimumEnforced: false, sections: [] };

  it("says the exam is off and hides the minimum while it is", async () => {
    rpc.question.examPool.mockResolvedValue({ ...pool, examEnabled: false });
    const wrapper = await mountSuspended(ExamQuestionPool, { props: { courseId: COURSE_ID } });
    await flushPromises();
    expect(wrapper.get("[data-testid=pool-exam-off]").text()).toContain("The final exam is off");
    expect(wrapper.text()).not.toContain("Minimum 40");
    expect(wrapper.text()).not.toContain("before publishing");
  });

  it("shows the minimum and what is missing while the exam is on", async () => {
    rpc.question.examPool.mockResolvedValue({ ...pool, examEnabled: true });
    const wrapper = await mountSuspended(ExamQuestionPool, { props: { courseId: COURSE_ID } });
    await flushPromises();
    expect(wrapper.text()).toContain("Minimum 40");
    expect(wrapper.text()).toContain("Add 37 more questions before publishing.");
    expect(wrapper.find("[data-testid=pool-exam-off]").exists()).toBe(false);
  });
});

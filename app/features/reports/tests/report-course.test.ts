import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { URadioGroup } from "#components";
import ReportCourse from "~/features/reports/components/ReportCourse.vue";
import ReportCourseDialog from "~/features/reports/components/ReportCourseDialog.vue";

// "Report this course" (M28, decision 0078): who gets the button, the reason and note rules, and each refusal.

const rpc = vi.hoisted(() => ({ courseReport: { create: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const session = vi.hoisted(() => ({ fetchSessionUser: vi.fn() }));
vi.mock("~/features/auth", () => session);

enableAutoUnmount(afterEach);

const COURSE_ID = "0190a1b2-0000-7000-8000-00000000000c";
const inBody = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid=${testId}]`);

beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = "";
  session.fetchSessionUser.mockResolvedValue({ emailVerified: true });
});

describe("ReportCourse", () => {
  async function mount() {
    const wrapper = await mountSuspended(ReportCourse, { props: { courseId: COURSE_ID }, attachTo: document.body });
    await flushPromises();
    return wrapper;
  }

  it("offers the button to a verified learner", async () => {
    const wrapper = await mount();
    expect(wrapper.find("[data-testid=report-course-open]").exists()).toBe(true);
  });

  it("shows the verify-email line instead to an unverified one", async () => {
    session.fetchSessionUser.mockResolvedValue({ emailVerified: false });
    const wrapper = await mount();
    expect(wrapper.find("[data-testid=report-course-open]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=report-course-unverified]").text()).toContain("Verify your email");
    expect(wrapper.get("a").attributes("href")).toContain("/verify-email?returnTo=");
  });

  it("shows nothing to a visitor", async () => {
    session.fetchSessionUser.mockResolvedValue(null);
    const wrapper = await mount();
    expect(wrapper.find("[data-testid=report-course]").exists()).toBe(false);
  });
});

describe("ReportCourseDialog", () => {
  async function open() {
    const wrapper = await mountSuspended(ReportCourseDialog, { props: { courseId: COURSE_ID }, attachTo: document.body });
    await flushPromises();
    return wrapper;
  }
  type Opened = Awaited<ReturnType<typeof open>>;

  async function choose(options: { wrapper: Opened; reason: string }) {
    options.wrapper.findComponent(URadioGroup).vm.$emit("update:modelValue", options.reason);
    await flushPromises();
  }
  async function typeNote(text: string) {
    const box = document.body.querySelector("textarea")!;
    box.value = text;
    box.dispatchEvent(new Event("input"));
    await flushPromises();
  }
  async function send() {
    document.body.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await flushPromises();
  }

  it("needs a reason", async () => {
    await open();
    await send();
    expect(document.body.textContent).toContain("Choose a reason");
    expect(rpc.courseReport.create).not.toHaveBeenCalled();
  });

  it("sends the reason without an empty note, and says the admin will look", async () => {
    rpc.courseReport.create.mockResolvedValue({ reported: true });
    const wrapper = await open();
    await choose({ wrapper, reason: "spam" });
    await send();
    expect(rpc.courseReport.create).toHaveBeenCalledWith({ courseId: COURSE_ID, reason: "spam" });
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("requires a note for 'other', and keeps it to 500 characters", async () => {
    rpc.courseReport.create.mockResolvedValue({ reported: true });
    const wrapper = await open();
    await choose({ wrapper, reason: "other" });
    await send();
    expect(document.body.textContent).toContain("Say what is wrong");
    await typeNote("a".repeat(501));
    await send();
    expect(document.body.textContent).toContain("Use at most 500 characters");
    expect(rpc.courseReport.create).not.toHaveBeenCalled();
    await typeNote("The audio is missing.");
    expect(document.body.textContent).toContain("21/500");
    await send();
    expect(rpc.courseReport.create).toHaveBeenCalledWith({ courseId: COURSE_ID, reason: "other", note: "The audio is missing." });
  });

  it.each([
    ["REPORT_ALREADY_OPEN", 409, "You already reported this course. The admin will look at it."],
    ["REPORT_OWN_COURSE", 400, "You can't report your own course."],
    ["COURSE_NOT_FOUND", 404, "This course isn't available any more."],
    ["RATE_LIMITED", 429, "Too many reports. Try again in a minute."],
  ])("shows the message for %s and stays open", async (code, status, message) => {
    rpc.courseReport.create.mockRejectedValue(new ORPCError(code, { status }));
    const wrapper = await open();
    await choose({ wrapper, reason: "copied" });
    await send();
    expect(inBody("course-report-problem")?.textContent).toContain(message);
    expect(wrapper.emitted("close")).toBeUndefined();
  });
});

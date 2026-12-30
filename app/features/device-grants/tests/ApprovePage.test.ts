import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ORPCError } from "@orpc/client";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { USelect } from "#components";
import type { CourseSummaryView, CourseView } from "#shared/contracts/course";
import { setSignedIn } from "~/features/auth";
import { resetMeSummary } from "~/features/me";
import ApprovePage from "~/features/device-grants/components/ApprovePage.vue";

// The Allow page (M26, decision 0066): it only looks a code up by itself; Allow and Deny are the author's presses.

const rpc = vi.hoisted(() => ({
  deviceGrant: { lookup: vi.fn(), approve: vi.fn(), deny: vi.fn() },
  course: { list: vi.fn(), get: vi.fn() },
  me: { summary: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
// Moving to the sign-in page is a page load (ad-boundary plugin); a test has none, so the router moves there.
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));

const CODE = "KQTMRTXP";
const SHOWN = "KQTM-RTXP";

const listed: CourseSummaryView = {
  id: "c1",
  slug: "sql",
  title: "<b>SQL</b> basics",
  status: "published",
  categoryId: null,
  coverUrl: null,
  version: 4,
  updatedAt: 0,
  hasUpdate: true,
  takenDown: false, archived: false,
};
/** course.get's version is the open update's: not the list's. */
const full = { id: "c1", title: "SQL basics (update)", status: "published", version: 9, update: { id: "u1", version: 9, baseVersion: 4, createdAt: 0, updatedAt: 0 } } as CourseView;

const refused = (code: string) => new ORPCError(code, { status: 400 });

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  resetMeSummary();
  rpc.deviceGrant.lookup.mockResolvedValue({ userCode: SHOWN, createdAt: Date.now() - 125_000, expiresAt: Date.now() + 475_000 });
  rpc.deviceGrant.approve.mockResolvedValue({ ok: true });
  rpc.deviceGrant.deny.mockResolvedValue({ ok: true });
  rpc.course.list.mockResolvedValue([listed]);
  rpc.course.get.mockResolvedValue(full);
});

async function open(address = `/approve?code=${SHOWN}`) {
  const wrapper = await mountSuspended(ApprovePage, { route: address });
  await flushPromises();
  return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof open>>;

async function press(options: { wrapper: Wrapper; button: "allow" | "deny" }) {
  const { wrapper, button } = options;
  await wrapper.get(`[data-testid=approve-${button}]`).trigger("click");
  await flushPromises();
}

async function pick(options: { wrapper: Wrapper; value: string }) {
  const { wrapper, value } = options;
  wrapper.findComponent(USelect).vm.$emit("update:modelValue", value);
  await flushPromises();
}

const noticeOf = (wrapper: Wrapper) => wrapper.get("[data-testid=approve-notice]").text();
const allowDisabled = (wrapper: Wrapper) => wrapper.get("[data-testid=approve-allow]").attributes("disabled") !== undefined;
const codeInAddress = () => useRouter().currentRoute.value.query.code;

describe("the code", () => {
  it("looks up a code from the link once, and sends nothing else that decides", async () => {
    const wrapper = await open();
    expect(rpc.deviceGrant.lookup.mock.calls).toEqual([[{ userCode: CODE }]]);
    expect(rpc.deviceGrant.approve).not.toHaveBeenCalled();
    expect(rpc.deviceGrant.deny).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(wrapper.get("[data-testid=approve-code]").text()).toBe(SHOWN);
    expect(wrapper.get("[data-testid=approve-asked]").text()).toBe("Asked for 2 minutes ago.");
    expect(wrapper.text()).toContain("Only allow a code your own AI just showed you. If someone sent you this link, press Deny.");
  });

  it("shows a box with no code, and looks up the typed one, which goes into the address", async () => {
    const wrapper = await open("/approve");
    expect(rpc.deviceGrant.lookup).not.toHaveBeenCalled();
    await wrapper.get("input").setValue("kqtm rtxp");
    await wrapper.get("form").trigger("submit");
    // UForm checks, then the address changes, then the lookup goes.
    await vi.waitFor(() => expect(wrapper.find("[data-testid=approve-code]").exists()).toBe(true));
    expect(rpc.deviceGrant.lookup.mock.calls).toEqual([[{ userCode: CODE }]]);
    expect(codeInAddress()).toBe(SHOWN);
    expect(wrapper.get("[data-testid=approve-code]").text()).toBe(SHOWN);
  });

  it("shows the box for a bad code, without a call", async () => {
    const wrapper = await open("/approve?code=hello");
    expect(rpc.deviceGrant.lookup).not.toHaveBeenCalled();
    expect(wrapper.get("input").element.value).toBe("hello");
  });

  it("keeps the box when the code is unknown", async () => {
    rpc.deviceGrant.lookup.mockRejectedValue(refused("DEVICE_CODE_NOT_FOUND"));
    const wrapper = await open();
    expect(noticeOf(wrapper)).toContain("This code is wrong, expired or already used.");
    expect(wrapper.find("form").exists()).toBe(true);
  });

  it.each(["RATE_LIMITED", "UNAVAILABLE"])("says to wait after %s", async (code) => {
    rpc.deviceGrant.lookup.mockRejectedValue(refused(code));
    expect(noticeOf(await open())).toBe("Wait a minute and try again.");
  });
});

describe("allow and deny", () => {
  it("allows a new draft with no question, then takes the code out of the address", async () => {
    const wrapper = await open();
    await press({ wrapper, button: "allow" });
    expect(rpc.deviceGrant.approve.mock.calls).toEqual([[{ userCode: SHOWN, target: "new" }]]);
    expect(confirm).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Allowed. Go back to your AI. It has 15 minutes to send the course.");
    await vi.waitFor(() => expect(codeInAddress()).toBeUndefined());
  });

  it("denies, says so, and takes the code out of the address", async () => {
    const wrapper = await open();
    await press({ wrapper, button: "deny" });
    expect(rpc.deviceGrant.deny.mock.calls).toEqual([[{ userCode: SHOWN }]]);
    expect(rpc.deviceGrant.approve).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Denied. Nothing will be saved.");
    await vi.waitFor(() => expect(codeInAddress()).toBeUndefined());
  });

  it("asks before saving into a course, and sends course.get's version", async () => {
    confirm.mockResolvedValue(true);
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    expect(rpc.course.get.mock.calls).toEqual([[{ id: "c1" }]]);
    await press({ wrapper, button: "allow" });
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Replace "<b>SQL</b> basics"?' }));
    expect(rpc.deviceGrant.approve.mock.calls).toEqual([[{ userCode: SHOWN, target: { courseId: "c1", expectedVersion: 9 } }]]);
  });

  it("keeps the version of the last course picked when an older answer comes late", async () => {
    confirm.mockResolvedValue(true);
    rpc.course.list.mockResolvedValue([listed, { ...listed, id: "c2", title: "Go" }]);
    let answerFirst: (view: CourseView) => void = () => undefined;
    rpc.course.get.mockReturnValueOnce(new Promise<CourseView>((resolve) => (answerFirst = resolve)));
    rpc.course.get.mockResolvedValueOnce({ ...full, id: "c2", version: 2 });
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    await pick({ wrapper, value: "c2" });
    answerFirst(full);
    await flushPromises();
    await press({ wrapper, button: "allow" });
    expect(rpc.deviceGrant.approve.mock.calls).toEqual([[{ userCode: SHOWN, target: { courseId: "c2", expectedVersion: 2 } }]]);
  });

  it.each([
    {
      name: "an open update's changes are lost",
      update: full.update,
      title: 'Replace "<b>SQL</b> basics"?',
      confirmLabel: "Allow and replace",
      text: "Your unpublished changes in this course's private update will be replaced. You can't undo this. Learners see nothing until you publish.",
    },
    {
      name: "a new update is started",
      update: null, takenDown: null,
      title: 'Save into "<b>SQL</b> basics"?',
      confirmLabel: "Allow",
      text: "The course goes into a new private update. Learners see nothing until you publish it.",
    },
  ])("says on a live course that $name, on the page and in the question", async ({ update, title, confirmLabel, text }) => {
    confirm.mockResolvedValue(false);
    rpc.course.get.mockResolvedValue({ ...full, update });
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    expect(wrapper.get("[data-testid=approve-loss]").text()).toBe(text);
    await press({ wrapper, button: "allow" });
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title, confirmLabel, description: text }));
  });

  it("clears the error when loading the course again works", async () => {
    rpc.course.get.mockRejectedValueOnce(refused("UNAVAILABLE"));
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    expect(noticeOf(wrapper)).toBe("Wait a minute and try again.");
    await wrapper.findAll("button").find((button) => button.text() === "Load the course again")!.trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=approve-notice]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=approve-loss]").exists()).toBe(true);
  });

  it("says a draft's content is lost", async () => {
    rpc.course.get.mockResolvedValue({ ...full, status: "draft", update: null });
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    expect(wrapper.get("[data-testid=approve-loss]").text()).toBe("Everything in this draft will be replaced. You can't undo this.");
    await press({ wrapper, button: "allow" });
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Replace "<b>SQL</b> basics"?', confirmLabel: "Allow and replace" }));
  });

  it("sends nothing when the question is cancelled", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    await press({ wrapper, button: "allow" });
    expect(rpc.deviceGrant.approve).not.toHaveBeenCalled();
    expect(allowDisabled(wrapper)).toBe(false);
  });

  it("can't allow a course before its version is loaded", async () => {
    rpc.course.get.mockReturnValue(new Promise(() => undefined));
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    expect(allowDisabled(wrapper)).toBe(true);
    await press({ wrapper, button: "allow" });
    expect(rpc.deviceGrant.approve).not.toHaveBeenCalled();
  });

  it("sends one call for a double press, with both buttons off meanwhile", async () => {
    rpc.deviceGrant.approve.mockReturnValue(new Promise(() => undefined));
    const wrapper = await open();
    const allow = wrapper.get("[data-testid=approve-allow]");
    void allow.trigger("click");
    void allow.trigger("click");
    await flushPromises();
    expect(rpc.deviceGrant.approve).toHaveBeenCalledTimes(1);
    expect(allowDisabled(wrapper)).toBe(true);
    expect(wrapper.get("[data-testid=approve-deny]").attributes("disabled")).toBeDefined();
  });

  it("asks once for a double press on a course", async () => {
    confirm.mockReturnValue(new Promise(() => undefined));
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    const allow = wrapper.get("[data-testid=approve-allow]");
    void allow.trigger("click");
    void allow.trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

describe("refusals", () => {
  it("goes back to the box when the code is gone at Allow", async () => {
    rpc.deviceGrant.approve.mockRejectedValue(refused("DEVICE_CODE_NOT_FOUND"));
    const wrapper = await open();
    await press({ wrapper, button: "allow" });
    expect(noticeOf(wrapper)).toContain("If you just pressed Allow, go back to your AI.");
    expect(wrapper.find("form").exists()).toBe(true);
  });

  it("loads the list again when the course is gone", async () => {
    confirm.mockResolvedValue(true);
    rpc.deviceGrant.approve.mockRejectedValue(refused("COURSE_NOT_FOUND"));
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    await press({ wrapper, button: "allow" });
    expect(rpc.course.list).toHaveBeenCalledTimes(2);
    expect(wrapper.get("[data-testid=approve-target]").text()).toBe("New draft");
    expect(noticeOf(wrapper)).toBe("That course is gone or archived. Choose again.");
  });

  it("loads a changed course again and waits for another press", async () => {
    confirm.mockResolvedValue(true);
    rpc.deviceGrant.approve.mockRejectedValueOnce(refused("VERSION_CONFLICT"));
    const wrapper = await open();
    await pick({ wrapper, value: "c1" });
    rpc.course.get.mockResolvedValue({ ...full, version: 10 });
    await press({ wrapper, button: "allow" });
    expect(noticeOf(wrapper)).toContain("This course changed.");
    expect(rpc.course.get).toHaveBeenCalledTimes(2);
    expect(rpc.deviceGrant.approve).toHaveBeenCalledTimes(1);
    await press({ wrapper, button: "allow" });
    expect(rpc.deviceGrant.approve).toHaveBeenLastCalledWith({ userCode: SHOWN, target: { courseId: "c1", expectedVersion: 10 } });
  });

  it("sends a signed-out author to sign in, and back to the code", async () => {
    rpc.deviceGrant.lookup.mockImplementation(async () => {
      // The session is over, so the sign-in page opens instead of sending them back.
      setSignedIn(false);
      throw refused("UNAUTHENTICATED");
    });
    await open();
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe("/sign-in"));
    expect(useRouter().currentRoute.value.query.returnTo).toBe(`/approve?code=${SHOWN}`);
  });

  it.each([
    { applicationsOpen: true, link: true },
    { applicationsOpen: false, link: false },
  ])("tells a learner they need an author account (applications open: $applicationsOpen)", async ({ applicationsOpen, link }) => {
    rpc.deviceGrant.lookup.mockRejectedValue(refused("FORBIDDEN"));
    rpc.me.summary.mockResolvedValue({ signedIn: true, isAuthor: false, isAdmin: false, applicationsOpen, applicationStatus: "none", courses: [], ownedCourseIds: [], points: null, profile: null, continueLearning: null, reapplyAt: null });
    const wrapper = await open();
    expect(wrapper.text()).toContain("You need an author account");
    expect(wrapper.find("[data-testid=approve-allow]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=approve-apply]").exists()).toBe(link);
    if (link) expect(wrapper.get("[data-testid=approve-apply]").attributes("href")).toBe("/become-an-author");
    else expect(wrapper.text()).toContain("Ask the site's admin");
  });
});

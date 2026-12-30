import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { setSignedIn } from "~/features/auth";
import CoursesPage from "~/pages/author/index.vue";
import CoursePage from "~/pages/author/courses/[id]/index.vue";

// Archive, restore and permanent delete on the course page, and the Archived view of the list (decision 0086).

const rpc = vi.hoisted(() => ({
  course: { get: vi.fn(), list: vi.fn(), hasLearners: vi.fn(), archive: vi.fn(), restore: vi.fn(), delete: vi.fn() },
  category: { list: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
vi.mock("@vueuse/core", async (importOriginal) => ({ ...(await importOriginal<typeof import("@vueuse/core")>()), useMediaQuery: () => ref(true) }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));
const toast = vi.hoisted(() => vi.fn());
mockNuxtImport("useToast", () => () => ({ add: toast }));
const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);

afterEach(() => {
  document.body.innerHTML = "";
});
enableAutoUnmount(afterEach);

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const UPDATE = { id: "u-1", version: 9, baseVersion: 2, createdAt: 1, updatedAt: 2 };
const draft = {
  id: COURSE_ID, slug: "intro", title: "Intro  to SQL", summary: "", description: "", categoryId: null, accessType: "free", status: "draft",
  coverUrl: null, examEnabled: false, examQuestionsPerTry: 20, examPoolSize: 0, examPoolMinimum: 40,
  publishProblems: [], publishedAt: null, version: 2, liveVersion: 2, update: null, takenDown: null, archivedAt: null, sections: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  confirm.mockResolvedValue(true);
  rpc.category.list.mockResolvedValue([]);
  rpc.course.hasLearners.mockResolvedValue({ hasLearners: false });
});

async function open(view: object = {}) {
  rpc.course.get.mockResolvedValue({ ...draft, ...view });
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}`, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

type Page = Awaited<ReturnType<typeof open>>;
const deleteInfo = (wrapper: Page) => wrapper.get("[data-testid=course-delete-info]").text();
const inBody = <T extends HTMLElement>(id: string) => document.body.querySelector<T>(`[data-testid=${id}]`);

async function typeTitle(value: string) {
  const input = inBody<HTMLInputElement>("delete-course-title")!;
  input.value = value;
  input.dispatchEvent(new Event("input"));
  await flushPromises();
}

describe("archive and restore", () => {
  it("archives with the live version, not the open update's, and then shows the course read-only", async () => {
    const live = { status: "published", version: 9, liveVersion: 2, update: UPDATE };
    const wrapper = await open(live);
    rpc.course.archive.mockResolvedValue({ ...draft, ...live, status: "unpublished", liveVersion: 3, archivedAt: Date.UTC(2026, 11, 20) });
    await wrapper.get("[data-testid=course-archive]").trigger("click");
    await flushPromises();
    expect(confirm.mock.calls[0]![0].description).toContain("Learners who started it can still finish it");
    expect(rpc.course.archive).toHaveBeenCalledWith({ id: COURSE_ID, expectedVersion: 2 });
    expect(wrapper.get("[data-testid=archived-notice]").text()).toContain("You archived this course on 20 Dec 2026");
    for (const gone of ["course-archive", "course-more-actions", "publishing", "start-update", "update-banner"]) expect(wrapper.find(`[data-testid=${gone}]`).exists(), gone).toBe(false);
    expect(wrapper.findAll("button").some((button) => button.text() === "Save")).toBe(false);
  });

  it("does nothing when the author says no", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = await open();
    await wrapper.get("[data-testid=course-archive]").trigger("click");
    await flushPromises();
    expect(rpc.course.archive).not.toHaveBeenCalled();
  });

  it("restores from the notice", async () => {
    const wrapper = await open({ archivedAt: 1 });
    rpc.course.restore.mockResolvedValue({ ...draft, version: 3, liveVersion: 3 });
    await wrapper.get("[data-testid=course-restore]").trigger("click");
    await flushPromises();
    expect(rpc.course.restore).toHaveBeenCalledWith({ id: COURSE_ID, expectedVersion: 2 });
    expect(wrapper.find("[data-testid=archived-notice]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=course-archive]").exists()).toBe(true);
  });
});

describe("delete permanently", () => {
  it.each([
    { name: "a published course", view: { status: "published" }, learners: false, says: "Archive the course first", archive: true },
    { name: "a published course with learners", view: { status: "published" }, learners: true, says: "You can archive it", archive: true },
    { name: "an archived course with learners", view: { status: "unpublished", archivedAt: 1 }, learners: true, says: "Learners have used this course. You can keep it archived.", archive: false },
    { name: "a taken-down course", view: { status: "unpublished", takenDown: { at: 1, reason: "Copied" } }, learners: false, says: "The admin took this course down", archive: true },
  ])("says why it can't be done: $name", async ({ view, learners, says, archive }) => {
    rpc.course.hasLearners.mockResolvedValue({ hasLearners: learners });
    const wrapper = await open(view);
    expect(deleteInfo(wrapper)).toContain(says);
    expect(wrapper.find("[data-testid=course-delete]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=course-archive]").exists()).toBe(archive);
  });

  it.each([{ name: "a draft", view: {} }, { name: "an archived course nobody started", view: { status: "unpublished", archivedAt: 1 } }])("asks for the title, then deletes: $name", async ({ view }) => {
    const wrapper = await open(view);
    await wrapper.get("[data-testid=course-delete]").trigger("click");
    await flushPromises();
    expect(document.body.querySelector("[role=dialog]")!.textContent).toContain("This can't be undone");
    const button = inBody<HTMLButtonElement>("delete-course-confirm")!;
    expect(button.disabled).toBe(true);
    await typeTitle("Intro");
    expect(button.disabled).toBe(true);
    await typeTitle("Intro to SQL");
    expect(button.disabled).toBe(false);
    rpc.course.delete.mockResolvedValue({ ok: true });
    button.click();
    await vi.waitFor(() => expect(rpc.course.delete).toHaveBeenCalledWith({ id: COURSE_ID, expectedVersion: 2 }));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/author"));
  });

  it("closes and says why when a learner started meanwhile", async () => {
    const wrapper = await open({ status: "unpublished", archivedAt: 1 });
    await wrapper.get("[data-testid=course-delete]").trigger("click");
    await flushPromises();
    await typeTitle("Intro to SQL");
    rpc.course.delete.mockRejectedValue(new ORPCError("COURSE_HAS_LEARNERS", { status: 409 }));
    inBody("delete-course-confirm")!.click();
    await vi.waitFor(() => expect(deleteInfo(wrapper)).toBe("Learners have used this course. You can keep it archived."));
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("the course list", () => {
  const item = (title: string, archived: boolean) => ({ id: `id-${title}`, title, status: "draft", takenDown: false, hasUpdate: false, archived, coverUrl: null, updatedAt: 1 });
  async function openList(route: string) {
    const wrapper = await mountSuspended(CoursesPage, { route });
    await flushPromises();
    return wrapper;
  }

  it("keeps archived courses in a view of their own", async () => {
    rpc.course.list.mockResolvedValue([item("Kept", false), item("Away", true)]);
    const wrapper = await openList("/author");
    expect(wrapper.findAll("li a").map((link) => link.text())).toEqual(["Kept"]);
    expect(wrapper.findAll("[role=tab]").map((tab) => tab.text().replace(/\s/g, ""))).toEqual(["All1", "Drafts1", "Archived1"]);
    wrapper.unmount();
    const archived = await openList("/author?view=archived");
    expect(archived.findAll("li a").map((link) => link.text())).toEqual(["Away"]);
  });

  it("shows no views while they would all hold the same courses", async () => {
    rpc.course.list.mockResolvedValue([item("Kept", false)]);
    const wrapper = await openList("/author");
    expect(wrapper.find("[data-testid=course-views]").exists()).toBe(false);
  });
});

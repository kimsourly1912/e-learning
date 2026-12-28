import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";

// The course editor on a narrow screen: publishing, cover, archive and delete are in the Course settings dialog, and one row above
// the tabs says how far publishing is.

const rpc = vi.hoisted(() => ({ course: { get: vi.fn() }, category: { list: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
vi.mock("@vueuse/core", async (importOriginal) => ({ ...(await importOriginal<typeof import("@vueuse/core")>()), useMediaQuery: () => ref(false) }));
mockNuxtImport("useToast", () => () => ({ add: vi.fn() }));

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const UPDATE = { id: "u-1", version: 5, baseVersion: 2, createdAt: 1, updatedAt: 2 };
const draft = {
  id: COURSE_ID, slug: "intro", title: "Intro", summary: "", description: "", categoryId: null, accessType: "free", status: "draft",
  coverUrl: null, examEnabled: false, examQuestionsPerTry: 20, examPoolSize: 0, examPoolMinimum: 40,
  publishProblems: ["CATEGORY_MISSING"], publishedAt: null, version: 2, liveVersion: 2, hasUpdate: false, update: null, takenDown: null, sections: [],
};

let wrapper: Awaited<ReturnType<typeof mountSuspended>>;

async function open(view: object) {
  rpc.course.get.mockResolvedValue({ ...draft, ...view });
  wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
  await flushPromises();
}

const dialog = () => document.querySelector<HTMLElement>("[data-testid=course-settings-dialog]");

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  rpc.category.list.mockResolvedValue([]);
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

describe("course settings on a narrow screen", () => {
  it("says how far a draft is, and keeps publishing, cover, archive and delete in the dialog", async () => {
    await open({});
    expect(wrapper.get("[data-testid=publishing-row]").text()).toContain("Publishing: 2 of 3 done");
    expect(wrapper.get("[data-testid=publishing-row]").text()).not.toContain("Review & publish");
    expect(wrapper.find("[data-testid=publishing]").exists()).toBe(false);

    await wrapper.get("[data-testid=course-settings-open]").trigger("click");
    await flushPromises();
    for (const text of ["Publishing", "Cover image", "Archive", "Delete permanently"]) expect(dialog()?.textContent).toContain(text);
  });

  it("closes the dialog and opens the right tab when a missing item is pressed", async () => {
    await open({});
    await wrapper.get("[data-testid=course-settings-open]").trigger("click");
    await flushPromises();
    dialog()?.querySelector<HTMLElement>("[data-testid=publish-checks] button")?.click();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await vi.waitFor(() => expect(wrapper.get("[role=tab][aria-selected=true]").text()).toBe("Details"));
  });

  it("offers Review & publish in the row once nothing is missing", async () => {
    await open({ publishProblems: [] });
    const row = wrapper.get("[data-testid=publishing-row]");
    expect(row.text()).toContain("Ready to publish");
    expect(row.text()).toContain("Review & publish");
  });

  it("says a published course is live; with an open update only the banner and the settings button show", async () => {
    await open({ status: "published", publishProblems: [] });
    expect(wrapper.get("[data-testid=publishing-row]").text()).toContain("This course is live");
    wrapper.unmount();

    await open({ status: "published", publishProblems: [], hasUpdate: true, update: UPDATE });
    expect(wrapper.find("[data-testid=publishing-row]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=course-settings-open]").exists()).toBe(true);
  });
});

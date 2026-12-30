import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CoursesPage from "~/pages/author/index.vue";

// The author's course list: one status per course, a count of what learners can open, and one "New course" button whose
// dialog never loses a typed title without asking.

const rpc = vi.hoisted(() => ({ course: { list: vi.fn(), create: vi.fn() }, stats: { overview: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));
const toast = vi.hoisted(() => vi.fn());
mockNuxtImport("useToast", () => () => ({ add: toast }));
const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);

// Vitest runs afterEach hooks last-declared first: the body is emptied after the page is unmounted.
afterEach(() => {
  document.body.innerHTML = "";
});
enableAutoUnmount(afterEach);

beforeEach(() => {
  vi.resetAllMocks();
  query = "";
  rpc.stats.overview.mockResolvedValue({ courses: [] });
});

interface CourseOptions {
  title: string;
  status?: "draft" | "published" | "unpublished";
  takenDown?: boolean;
  hasUpdate?: boolean;
}

function course(options: CourseOptions) {
  const { title, status = "draft", takenDown = false, hasUpdate = false } = options;
  return { id: `id-of-${title}`, title, status, takenDown, hasUpdate, coverUrl: null, updatedAt: 1 };
}

/** The list at an address like "?view=draft". */
let query = "";

async function openList(courses: ReturnType<typeof course>[]) {
  rpc.course.list.mockResolvedValue(courses);
  const wrapper = await mountSuspended(CoursesPage, { route: `/author${query}`, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

type Page = Awaited<ReturnType<typeof openList>>;

const newCourseButtons = (wrapper: Page) => wrapper.findAll("button").filter((button) => button.text() === "New course");
const dialog = () => document.body.querySelector<HTMLElement>("[role=dialog]");
const titleInput = () => dialog()!.querySelector<HTMLInputElement>("input")!;

const tabsOf = (wrapper: Page) => wrapper.findAll("[role=tab]").map((tab) => tab.text().replace(/\s/g, ""));

async function openDialog(wrapper: Page) {
  const button = newCourseButtons(wrapper)[0]!;
  (button.element as HTMLButtonElement).focus();
  await button.trigger("click");
  await flushPromises();
}

async function typeTitle(value: string) {
  titleInput().value = value;
  titleInput().dispatchEvent(new Event("input"));
  await flushPromises();
}

async function pressEscape() {
  dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await flushPromises();
}

describe("the author's course list", () => {
  it("gives each course one status, with an open update beside it, and no address", async () => {
    const wrapper = await openList([
      course({ title: "Draft" }),
      course({ title: "Live", status: "published", hasUpdate: true }),
      course({ title: "Hidden", status: "unpublished" }),
      course({ title: "Down", status: "published", takenDown: true, hasUpdate: true }),
    ]);
    const badges = wrapper.findAll("li").map((card) => card.get("div").text().replace(/\s/g, ""));
    expect(badges).toEqual(["draft", "publishedUpdateinprogress", "unpublished", "TakendownUpdateinprogress"]);
    expect(wrapper.findAll("li h2").map((title) => title.text())).toEqual(["Draft", "Live", "Hidden", "Down"]);
    expect(wrapper.text()).not.toContain("/courses/");
    // Only a course learners can open has a page to view.
    expect(wrapper.findAll("[data-testid=course-view-page]").map((link) => link.attributes("href"))).toEqual(["/courses/id-of-Live"]);
  });

  it("counts as published only what learners can open", async () => {
    const live = ["a", "b", "c", "d", "e"].map((title) => course({ title, status: "published" }));
    const wrapper = await openList([...live, course({ title: "f", status: "published", takenDown: true })]);
    expect(tabsOf(wrapper)).toEqual(["All6", "Published5", "Takendown1"]);
  });

  it("filters by the tab and the search in the address", async () => {
    query = "?view=draft&q=web";
    const courses = [course({ title: "Web basics", status: "published" }), course({ title: "Web extra" }), course({ title: "Cooking" })];
    const wrapper = await openList(courses);
    expect(wrapper.findAll("li h2").map((title) => title.text())).toEqual(["Web extra"]);
    wrapper.unmount();
    query = "?q=zzz";
    const none = await openList(courses);
    expect(none.text()).toContain("No course matches.");
  });

  it("shows the search only once there are many courses", async () => {
    const many = ["a", "b", "c", "d", "e", "f", "g"].map((title) => course({ title }));
    const few = await openList(many.slice(1));
    expect(few.find("input[type=search]").exists()).toBe(false);
    few.unmount();
    expect((await openList(many)).find("input[type=search]").exists()).toBe(true);
  });

  it("shows how many learners a course has, and only the course when that can't be read", async () => {
    rpc.stats.overview.mockResolvedValue({ courses: [{ courseId: "id-of-Live", learners: 1 }] });
    const wrapper = await openList([course({ title: "Live", status: "published" }), course({ title: "Draft" })]);
    expect(wrapper.findAll("[data-testid=course-learners]").map((line) => line.text())).toEqual(["1 learner"]);
    wrapper.unmount();
    rpc.stats.overview.mockRejectedValue(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    const failed = await openList([course({ title: "Live", status: "published" })]);
    expect(failed.findAll("li")).toHaveLength(1);
    expect(failed.find("[data-testid=course-learners]").exists()).toBe(false);
    expect(toast).not.toHaveBeenCalled();
  });

  it("has exactly one New course button, with courses and without", async () => {
    expect(newCourseButtons(await openList([course({ title: "One" })]))).toHaveLength(1);
    const empty = await openList([]);
    expect(empty.text()).toContain("No courses yet.");
    expect(newCourseButtons(empty)).toHaveLength(1);
  });

  it("says a failed load is an error, not an empty list, and Try again loads it", async () => {
    rpc.course.list.mockRejectedValueOnce(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    rpc.course.list.mockResolvedValueOnce([course({ title: "One" })]);
    const wrapper = await mountSuspended(CoursesPage, { route: "/author" });
    await flushPromises();
    expect(wrapper.find("[data-testid=author-load-error]").exists()).toBe(true);
    expect(wrapper.text()).not.toContain("No courses yet.");
    expect(wrapper.text()).not.toContain("published");
    expect(toast).not.toHaveBeenCalled();

    await wrapper.findAll("button").find((button) => button.text() === "Try again")!.trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=author-load-error]").exists()).toBe(false);
    expect(wrapper.findAll("li")).toHaveLength(1);
  });

  it("shows no button to a refused account", async () => {
    rpc.course.list.mockRejectedValue(new ORPCError("FORBIDDEN", { status: 403 }));
    const wrapper = await mountSuspended(CoursesPage, { route: "/author" });
    await flushPromises();
    expect(wrapper.findAll("button")).toHaveLength(0);
  });
});

describe("the New course dialog", () => {
  it("asks before it drops a typed title, and gives the focus back to the button", async () => {
    const wrapper = await openList([]);
    await openDialog(wrapper);
    await vi.waitFor(() => expect(document.activeElement).toBe(titleInput()));
    await typeTitle("Web basics");

    confirm.mockResolvedValueOnce(false);
    await pressEscape();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(titleInput().value).toBe("Web basics");

    confirm.mockResolvedValueOnce(true);
    await pressEscape();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(newCourseButtons(wrapper)[0]!.element));
  });

  it("stays open while the draft is being made, and keeps the title after an error", async () => {
    let fail: (error: unknown) => void = () => undefined;
    rpc.course.create.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    const wrapper = await openList([]);
    await openDialog(wrapper);
    await typeTitle("Web basics");
    dialog()!.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(rpc.course.create).toHaveBeenCalledWith({ title: "Web basics" }));

    await pressEscape();
    expect(dialog()).not.toBeNull();
    expect(confirm).not.toHaveBeenCalled();

    fail(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    await flushPromises();
    expect(titleInput().value).toBe("Web basics");
    expect(navigate).not.toHaveBeenCalled();
  });
});

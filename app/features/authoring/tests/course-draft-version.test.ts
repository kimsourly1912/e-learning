import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import CoverPanel from "~/features/authoring/components/CoverPanel.vue";

// In a draft every outline change moves the course's version on (decision 0072). This tab's own changes must never give
// it a false 409: the fake server below keeps one version, moves it on with every write and refuses a stale one.

const rpc = vi.hoisted(() => ({
  course: { get: vi.fn(), update: vi.fn(), uploadCover: vi.fn(), publish: vi.fn() },
  section: { create: vi.fn() },
  category: { list: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
mockNuxtImport("useToast", () => () => ({ add: vi.fn() }));

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

function newCourse() {
  return {
    id: COURSE_ID,
    slug: "intro",
    title: "Intro",
    summary: "",
    description: "",
    categoryId: null as string | null,
    accessType: "free",
    status: "draft",
    coverUrl: null as string | null,
    examEnabled: false,
    examQuestionsPerTry: 20,
    examPoolSize: 40,
    examPoolMinimum: 40,
    publishProblems: [],
    publishedAt: null,
    version: 1,
    liveVersion: 1,
    update: null,
    sections: [] as { id: string; title: string; version: number; lessons: never[] }[],
  };
}

let saved = newCourse();

/** One write as the server does it: 409 for a stale version (when the call sends one), else the version moves on. */
function write(options: { expectedVersion?: number; changes: Partial<ReturnType<typeof newCourse>>; bumps?: number }) {
  const { expectedVersion, changes, bumps = 1 } = options;
  if (expectedVersion !== undefined && expectedVersion !== saved.version) {
    throw new ORPCError("VERSION_CONFLICT", { status: 409, data: { currentVersion: saved.version } });
  }
  const version = saved.version + bumps;
  saved = { ...saved, ...changes, version, liveVersion: version };
  return structuredClone(saved);
}

function addSection(title: string) {
  return write({ changes: { sections: [...saved.sections, { id: `section-${saved.sections.length}`, title, version: 1, lessons: [] }] } });
}

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  saved = newCourse();
  rpc.category.list.mockResolvedValue([]);
  rpc.course.get.mockImplementation(async () => structuredClone(saved));
  rpc.section.create.mockImplementation(async (input: { title: string }) => addSection(input.title));
  rpc.course.update.mockImplementation(async ({ id: _id, expectedVersion, ...changes }) => write({ expectedVersion, changes }));
  rpc.course.uploadCover.mockImplementation(async ({ expectedVersion }) => write({ expectedVersion, changes: { coverUrl: "/files/covers/a.png" } }));
  rpc.course.publish.mockImplementation(async ({ expectedVersion }) => write({ expectedVersion, changes: { status: "published" } }));
});

async function openCourse() {
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
  await flushPromises();
  return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof openCourse>>;

async function typeInto(options: { wrapper: Wrapper; label: string; value: string }) {
  const { wrapper, label, value } = options;
  const found = wrapper.findAll("label").find((item) => item.text() === label)!;
  await wrapper.get(`#${found.attributes("for")}`).setValue(value);
  await flushPromises();
}

async function addSectionOnPage(options: { wrapper: Wrapper; title: string }) {
  const { wrapper, title } = options;
  const open = () => wrapper.findAll("label").some((item) => item.text() === "New section");
  if (!open()) await wrapper.findAll("button").find((button) => button.text() === "Add section")!.trigger("click");
  await typeInto({ wrapper, label: "New section", value: title });
  const input = wrapper.findAll("label").find((item) => item.text() === "New section")!.attributes("for");
  await wrapper.findAll("form").find((form) => form.find(`#${input}`).exists())!.trigger("submit");
  await vi.waitFor(() => expect(saved.sections.map((section) => section.title)).toContain(title));
  await flushPromises();
}

async function saveDetails(wrapper: Wrapper) {
  await wrapper.get("form#course-details").trigger("submit");
}

const conflictShown = (wrapper: Wrapper) => wrapper.find("[data-testid=version-conflict]").exists();

describe("a draft edited in one tab", () => {
  it("outline changes, then the details, the cover, the exam switch and publish: every call has the current version", async () => {
    const wrapper = await openCourse();
    // Typed before the outline changes, so the form must take their version without losing the text.
    await typeInto({ wrapper, label: "Summary", value: "Typed first" });
    await addSectionOnPage({ wrapper, title: "One" });
    await saveDetails(wrapper);
    await vi.waitFor(() => expect(saved.summary).toBe("Typed first"));
    await flushPromises();

    await addSectionOnPage({ wrapper, title: "Two" });
    wrapper.findAllComponents(CoverPanel)[0]!.vm.$emit("pick", new File(["x"], "cover.png", { type: "image/png" }));
    await vi.waitFor(() => expect(saved.coverUrl).not.toBeNull());
    await flushPromises();

    await addSectionOnPage({ wrapper, title: "Three" });
    await wrapper.get("[data-testid=exam-switch]").trigger("click");
    await vi.waitFor(() => expect(saved.examEnabled).toBe(true));
    await flushPromises();

    await addSectionOnPage({ wrapper, title: "Four" });
    await wrapper.findAll("button").find((button) => button.text() === "Review & publish")!.trigger("click");
    await flushPromises();
    [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Publish course")!.click();
    await vi.waitFor(() => expect(saved.status).toBe("published"));
    await flushPromises();

    expect(saved).toMatchObject({ summary: "Typed first", version: 1 + 4 + 4 });
    expect(conflictShown(wrapper)).toBe(false);
    wrapper.unmount();
  });

  it("a lesson saved in another tab: the details save is a 409 that keeps the typed text and offers the latest version", async () => {
    const wrapper = await openCourse();
    await typeInto({ wrapper, label: "Summary", value: "Typed here" });
    write({ changes: {} });
    await saveDetails(wrapper);
    await vi.waitFor(() => expect(conflictShown(wrapper)).toBe(true));
    expect(saved.summary).toBe("");
    const field = wrapper.findAll("label").find((item) => item.text() === "Summary")!.attributes("for");
    expect((wrapper.get(`#${field}`).element as HTMLInputElement).value).toBe("Typed here");
    expect(wrapper.get("[data-testid=version-conflict]").text()).toContain("Load the latest version");
    wrapper.unmount();
  });
});

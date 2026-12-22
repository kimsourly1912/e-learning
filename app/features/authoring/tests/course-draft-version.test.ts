import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { UFileUpload } from "#components";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import CoverPanel from "~/features/authoring/components/CoverPanel.vue";
import ReorderBoard from "~/features/authoring/components/ReorderBoard.vue";

// In a draft every outline change moves the course's version on (decision 0072). This tab's own changes must never give
// it a false 409: the fake server below keeps one version, moves it on with every write and refuses a stale one.
// Nor may they take the version of another tab's save without its details: the next save would overwrite them.

const rpc = vi.hoisted(() => ({
  course: { get: vi.fn(), update: vi.fn(), uploadCover: vi.fn(), publish: vi.fn(), unpublish: vi.fn(), replaceFromFile: vi.fn() },
  courseUpdate: { start: vi.fn() },
  section: { create: vi.fn(), update: vi.fn() },
  category: { list: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
vi.mock("~/utils/confirm", () => ({ useConfirm: () => async () => true }));
mockNuxtImport("useToast", () => () => ({ add: vi.fn() }));

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

const UPDATE = { id: "22222222-2222-4222-8222-222222222222", version: 5, baseVersion: 2, createdAt: 1, updatedAt: 2 };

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
    update: null as typeof UPDATE | null,
    sections: [] as { id: string; title: string; version: number; lessons: never[] }[],
  };
}

let saved = newCourse();

/** A published course with an open update: `version` is the update's, `liveVersion` the published course's. */
const withUpdate = () => ({ ...newCourse(), status: "published", version: UPDATE.version, liveVersion: 2, update: UPDATE });

/** One write as the server does it: 409 for a stale version (when the call sends one), else the version moves on. */
function write(options: { expectedVersion?: number; changes: Partial<ReturnType<typeof newCourse>>; bumps?: number }) {
  const { expectedVersion, changes, bumps = 1 } = options;
  if (expectedVersion !== undefined && expectedVersion !== saved.version) {
    throw new ORPCError("VERSION_CONFLICT", { status: 409, data: { currentVersion: saved.version } });
  }
  const version = saved.version + bumps;
  saved = saved.update
    ? { ...saved, ...changes, version, update: { ...saved.update, version } }
    : { ...saved, ...changes, version, liveVersion: version };
  return structuredClone(saved);
}

function addSection(title: string) {
  return write({ changes: { sections: [...saved.sections, { id: `section-${saved.sections.length}`, title, version: 1, lessons: [] }] } });
}

/** Moves a section's own version on, with a new title or (as a reorder does) without one. */
function writeSection(options: { id: string; title?: string }) {
  const { id, title } = options;
  return write({
    changes: { sections: saved.sections.map((item) => (item.id === id ? { ...item, title: title ?? item.title, version: item.version + 1 } : item)) },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  saved = newCourse();
  rpc.category.list.mockResolvedValue([]);
  rpc.course.get.mockImplementation(async () => structuredClone(saved));
  rpc.section.create.mockImplementation(async (input: { title: string }) => addSection(input.title));
  rpc.section.update.mockImplementation(async ({ id, expectedVersion, title }) => {
    if (saved.sections.find((item) => item.id === id)?.version !== expectedVersion) throw new ORPCError("VERSION_CONFLICT", { status: 409 });
    return writeSection({ id, title });
  });
  rpc.course.update.mockImplementation(async ({ id: _id, expectedVersion, ...changes }) => write({ expectedVersion, changes }));
  rpc.course.uploadCover.mockImplementation(async ({ expectedVersion }) => write({ expectedVersion, changes: { coverUrl: "/files/covers/a.png" } }));
  rpc.course.publish.mockImplementation(async ({ expectedVersion }) => write({ expectedVersion, changes: { status: "published" } }));
  // Guarded by the published course's version; an open update's own version stays, as on the server.
  rpc.course.unpublish.mockImplementation(async ({ expectedVersion }) => {
    if (expectedVersion !== saved.liveVersion) throw new ORPCError("VERSION_CONFLICT", { status: 409 });
    saved = { ...saved, status: "unpublished", liveVersion: saved.liveVersion + 1 };
    return structuredClone(saved);
  });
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

function field(options: { wrapper: Wrapper; label: string }) {
  const { wrapper, label } = options;
  const found = wrapper.findAll("label").find((item) => item.text() === label)!;
  return (wrapper.get(`#${found.attributes("for")}`).element as HTMLInputElement).value;
}

/** Opens the header's More actions menu and presses one item (the menu is drawn in the body). */
async function pressMore(options: { wrapper: Wrapper; testId: string }) {
  const { wrapper, testId } = options;
  await wrapper.get("[data-testid=course-more-actions]").trigger("click");
  await flushPromises();
  document.querySelector<HTMLElement>(`[data-testid=${testId}]`)!.click();
  await flushPromises();
}

/** Changes of this tab whose answer can hold another tab's work: none of them sends the version the form was filled from. */
const UNGUARDED = [
  { name: "adds a section", start: newCourse, change: (wrapper: Wrapper) => addSectionOnPage({ wrapper, title: "One" }) },
  { name: "unpublishes, with an update open", start: withUpdate, change: (wrapper: Wrapper) => pressMore({ wrapper, testId: "unpublish" }) },
];

describe.each(UNGUARDED)("another tab saves a new title, then this tab $name", ({ start, change }) => {
  it("with a typed summary: it stays, the notice shows at once, and the save is a 409 that leaves the title", async () => {
    saved = start();
    const wrapper = await openCourse();
    await typeInto({ wrapper, label: "Summary", value: "Typed here" });
    write({ changes: { title: "From the other tab" } });
    await change(wrapper);
    expect(field({ wrapper, label: "Summary" })).toBe("Typed here");
    expect(conflictShown(wrapper)).toBe(true);

    await saveDetails(wrapper);
    await vi.waitFor(() => expect(rpc.course.update).toHaveBeenCalledTimes(1));
    await flushPromises();
    await expect(rpc.course.update.mock.results[0]!.value).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(saved).toMatchObject({ title: "From the other tab", summary: "" });
    expect(field({ wrapper, label: "Summary" })).toBe("Typed here");
    wrapper.unmount();
  });

  it("with nothing typed: the form shows the new title, and the next save keeps it", async () => {
    saved = start();
    const wrapper = await openCourse();
    write({ changes: { title: "From the other tab" } });
    await change(wrapper);
    expect(field({ wrapper, label: "Title" })).toBe("From the other tab");
    expect(conflictShown(wrapper)).toBe(false);

    await typeInto({ wrapper, label: "Summary", value: "Typed after" });
    await saveDetails(wrapper);
    await vi.waitFor(() => expect(saved.summary).toBe("Typed after"));
    expect(saved.title).toBe("From the other tab");
    wrapper.unmount();
  });
});

describe("Start update", () => {
  it("fills the form from the new update, so the \"changed in another tab\" notice goes", async () => {
    saved = withUpdate();
    const wrapper = await openCourse();
    await typeInto({ wrapper, label: "Summary", value: "Typed here" });
    // Another tab publishes the update: the course is read-only again and this save is too late.
    saved = { ...saved, version: 3, liveVersion: 3, update: null };
    await saveDetails(wrapper);
    await vi.waitFor(() => expect(conflictShown(wrapper)).toBe(true));

    rpc.courseUpdate.start.mockImplementation(async () => {
      saved = { ...saved, version: 4, update: { ...UPDATE, version: 4, baseVersion: 3 } };
      return structuredClone(saved);
    });
    await wrapper.get("[data-testid=start-update]").trigger("click");
    await flushPromises();
    expect(field({ wrapper, label: "Summary" })).toBe("");
    expect(conflictShown(wrapper)).toBe(false);
    wrapper.unmount();
  });
});

describe("Replace from file", () => {
  it.each([
    { name: "a draft: no update", start: newCourse, expected: { expectedVersion: 1, expectedUpdateId: null } },
    { name: "an open update: its version and its id", start: withUpdate, expected: { expectedVersion: 5, expectedUpdateId: UPDATE.id } },
  ])("sends what the page holds for $name", async ({ start, expected }) => {
    saved = start();
    rpc.course.replaceFromFile.mockResolvedValue({ courseId: COURSE_ID, version: 9, notes: { unmatchedCategory: null, publishProblems: [], ignoredFiles: [] } });
    const wrapper = await openCourse();
    await pressMore({ wrapper, testId: "course-replace-open" });
    wrapper.getComponent(UFileUpload).vm.$emit("update:modelValue", new File(["x"], "course.zip", { type: "application/zip" }));
    await flushPromises();
    document.querySelector<HTMLElement>("[data-testid=course-replace-submit]")!.click();
    await flushPromises();
    expect(rpc.course.replaceFromFile).toHaveBeenCalledExactlyOnceWith({ id: COURSE_ID, ...expected, file: expect.any(File) });
    wrapper.unmount();
  });
});

describe("Rename section", () => {
  async function openRename() {
    addSection("One");
    const wrapper = await openCourse();
    await wrapper.get("[aria-label='Rename section']").trigger("click");
    await wrapper.get("[aria-label='Section title']").setValue("Typed here");
    return wrapper;
  }

  async function saveRename(wrapper: Wrapper) {
    await wrapper.findAll("form").find((form) => form.find("[aria-label='Section title']").exists())!.trigger("submit");
    await flushPromises();
  }

  it("another tab renamed it, then this tab adds a section: 409, the text stays, the newer title shows, the next press saves", async () => {
    const wrapper = await openRename();
    writeSection({ id: "section-0", title: "From the other tab" });
    // Its answer brings the renamed section and its new version here.
    await addSectionOnPage({ wrapper, title: "Two" });

    await saveRename(wrapper);
    await vi.waitFor(() => expect(rpc.section.update).toHaveBeenCalledTimes(1));
    await flushPromises();
    expect(saved.sections[0]!.title).toBe("From the other tab");
    expect((wrapper.get("[aria-label='Section title']").element as HTMLInputElement).value).toBe("Typed here");
    expect(wrapper.get("[data-testid=section-0]").text()).toContain("Another tab renamed this section to “From the other tab”");

    await saveRename(wrapper);
    await vi.waitFor(() => expect(saved.sections[0]!.title).toBe("Typed here"));
    await flushPromises();
    expect(wrapper.find("[aria-label='Section title']").exists()).toBe(false);
    wrapper.unmount();
  });

  it("this tab's own changes while the box is open give no false 409", async () => {
    const wrapper = await openRename();
    await addSectionOnPage({ wrapper, title: "Two" });
    // A reorder moves the section's own version on.
    wrapper.getComponent(ReorderBoard).vm.$emit("update", writeSection({ id: "section-0" }) as never, true);
    await flushPromises();
    await saveRename(wrapper);
    await vi.waitFor(() => expect(saved.sections[0]!.title).toBe("Typed here"));
    expect(rpc.section.update).toHaveBeenCalledExactlyOnceWith({ id: "section-0", expectedVersion: 2, title: "Typed here" });
    wrapper.unmount();
  });

  it("a lost connection isn't a refusal: the next press still gets the 409", async () => {
    const wrapper = await openRename();
    writeSection({ id: "section-0", title: "From the other tab" });
    await addSectionOnPage({ wrapper, title: "Two" });
    rpc.section.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await saveRename(wrapper);
    await vi.waitFor(() => expect(rpc.section.update).toHaveBeenCalledTimes(1));
    await flushPromises();
    await saveRename(wrapper);
    await vi.waitFor(() => expect(rpc.section.update).toHaveBeenCalledTimes(2));
    await flushPromises();
    expect(saved.sections[0]!.title).toBe("From the other tab");
    wrapper.unmount();
  });
});

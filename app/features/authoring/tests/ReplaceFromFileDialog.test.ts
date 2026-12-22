import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { UApp, UFileUpload } from "#components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import ReplaceFromFileDialog from "~/features/authoring/components/ReplaceFromFileDialog.vue";

// "Replace from course file": the draft's id and the version this page holds go with the file, a refused file lists its
// problems like the import dialog and changes nothing, and each 409 says what to do next.

const rpc = vi.hoisted(() => ({ course: { replaceFromFile: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
mockNuxtImport("navigateTo", () => vi.fn());

const replaced = vi.fn();
const stale = vi.fn();
const open = ref(true);
const draft = ref(true);
let mounted: { unmount: () => void } | null = null;

beforeEach(() => {
  vi.resetAllMocks();
  open.value = true;
  draft.value = true;
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

async function mountDialog() {
  const Host = defineComponent({
    render: () => h(UApp, null, {
      default: () => h(ReplaceFromFileDialog, {
        open: open.value,
        "onUpdate:open": (value: boolean) => (open.value = value),
        courseId: "c-1",
        version: 7,
        updateId: "u-1",
        draft: draft.value,
        onReplaced: replaced,
        onStale: stale,
      }),
    }),
  });
  const wrapper = await mountSuspended(Host, { attachTo: document.body });
  mounted = wrapper;
  return wrapper;
}

const byId = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid=${id}]`);
const submit = () => byId("course-replace-submit") as HTMLButtonElement;

interface PickOptions {
  wrapper: Awaited<ReturnType<typeof mountDialog>>;
  name?: string;
}

async function pick(options: PickOptions) {
  const { wrapper, name = "course.zip" } = options;
  wrapper.findComponent(UFileUpload).vm.$emit("update:modelValue", new File([new Uint8Array(20)], name, { type: "application/zip" }));
  await flushPromises();
}

describe("ReplaceFromFileDialog", () => {
  it("starts with Replace off and says the address stays the same", async () => {
    await mountDialog();
    expect(submit().disabled).toBe(true);
    expect(document.body.textContent).toContain("The course address stays the same");
  });

  it("sends the course id, the held version and the file once, then reports the new draft and closes", async () => {
    let finish: (value: unknown) => void = () => undefined;
    rpc.course.replaceFromFile.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    submit().click();
    await flushPromises();
    expect(rpc.course.replaceFromFile).toHaveBeenCalledTimes(1);
    expect(rpc.course.replaceFromFile.mock.calls[0]![0]).toMatchObject({ id: "c-1", expectedVersion: 7, expectedUpdateId: "u-1" });
    expect(rpc.course.replaceFromFile.mock.calls[0]![0].file).toBeInstanceOf(File);
    const result = { courseId: "c-1", version: 8, notes: { unmatchedCategory: null, publishProblems: [], ignoredFiles: [] } };
    finish(result);
    await flushPromises();
    expect(replaced).toHaveBeenCalledWith(result);
    expect(open.value).toBe(false);
  });

  it("lists the problems like the import dialog, says nothing was replaced and keeps the dialog open", async () => {
    rpc.course.replaceFromFile.mockRejectedValue(
      new ORPCError("COURSE_FILE_INVALID", {
        status: 400,
        data: { problems: [{ code: "MANIFEST_MISSING", message: "There is no course.json." }], moreProblems: 2 },
      }),
    );
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();
    expect(byId("course-replace-problems-title")?.textContent).toContain("3 problems in this file. Nothing was replaced.");
    expect(document.body.querySelectorAll("[data-testid=course-problem-group]")).toHaveLength(1);
    expect(byId("course-problem-more")?.textContent).toContain("and 2 more");
    expect(open.value).toBe(true);
    expect(replaced).not.toHaveBeenCalled();
  });

  it("on VERSION_CONFLICT says nothing was replaced and offers 'Load the latest version', which asks the page to reload", async () => {
    rpc.course.replaceFromFile.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409, data: { currentVersion: 9 } }));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();
    expect(byId("course-replace-failure")?.textContent).toContain("changed in another tab or window");
    expect(submit().disabled).toBe(true);
    (byId("course-replace-load-latest") as HTMLButtonElement).click();
    await flushPromises();
    expect(stale).toHaveBeenCalledTimes(1);
    expect(byId("course-replace-load-latest")).toBeNull();
    expect(submit().disabled).toBe(false);
  });

  it("on COURSE_NOT_DRAFT (a race: the draft was published meanwhile) says so and asks the page to reload", async () => {
    rpc.course.replaceFromFile.mockRejectedValue(new ORPCError("COURSE_NOT_DRAFT", { status: 409 }));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();
    expect(byId("course-replace-failure")?.textContent).toContain("published in another tab");
    expect(stale).toHaveBeenCalledTimes(1);
  });

  it("on UPDATE_ALREADY_OPEN says an update is open and asks the page to reload", async () => {
    rpc.course.replaceFromFile.mockRejectedValue(new ORPCError("UPDATE_ALREADY_OPEN", { status: 409 }));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();
    expect(byId("course-replace-failure")?.textContent).toContain("already has an update");
    expect(stale).toHaveBeenCalledTimes(1);
  });

  it("for a course that has left draft says the file goes into its private update, and sends the held version", async () => {
    draft.value = false;
    rpc.course.replaceFromFile.mockResolvedValue({ courseId: "c-1", version: 8, notes: { unmatchedCategory: null, publishProblems: [], ignoredFiles: [] } });
    const wrapper = await mountDialog();
    expect(document.body.textContent).toContain("private update");
    expect(document.body.textContent).toContain("learners see nothing until you publish");
    expect(document.body.textContent).not.toContain("replaces this draft");
    await pick({ wrapper });
    expect(submit().disabled).toBe(false);
    expect(submit().textContent).toContain("Replace in update");
    submit().click();
    await flushPromises();
    expect(rpc.course.replaceFromFile).toHaveBeenCalledWith(expect.objectContaining({ id: "c-1", expectedVersion: 7 }));
    expect(replaced).toHaveBeenCalledTimes(1);
  });
});

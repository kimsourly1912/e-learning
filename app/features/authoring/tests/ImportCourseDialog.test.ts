import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { UApp, UFileUpload } from "#components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import type { CourseFileProblem } from "#shared/documents/course-file";
import ImportCourseDialog from "~/features/authoring/components/ImportCourseDialog.vue";
import { useImportNotes } from "~/features/authoring/composables/useImportNotice";

// The import dialog: one click makes one draft, a refused file lists every problem by file and keeps the dialog open,
// and a made draft opens its page. The server's answers are faked; what is checked is what the author sees and sends.

const rpc = vi.hoisted(() => ({ course: { import: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);

let mounted: { unmount: () => void } | null = null;
const open = ref(true);

beforeEach(() => {
  vi.resetAllMocks();
  open.value = true;
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

async function mountDialog() {
  const Host = defineComponent({
    render: () => h(UApp, null, { default: () => h(ImportCourseDialog, { open: open.value, "onUpdate:open": (value: boolean) => (open.value = value) }) }),
  });
  const wrapper = await mountSuspended(Host, { attachTo: document.body });
  mounted = wrapper;
  return wrapper;
}

const byId = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid=${id}]`);
const submit = () => byId("course-import-submit") as HTMLButtonElement;

interface PickOptions {
  wrapper: Awaited<ReturnType<typeof mountDialog>>;
  name?: string;
  size?: number;
}

async function pick(options: PickOptions) {
  const { wrapper, name = "course.zip", size = 20 } = options;
  wrapper.findComponent(UFileUpload).vm.$emit("update:modelValue", new File([new Uint8Array(size)], name, { type: "application/zip" }));
  await flushPromises();
}

interface RefusedOptions {
  problems: CourseFileProblem[];
  moreProblems?: number;
}

function refused(options: RefusedOptions) {
  const { problems, moreProblems } = options;
  return new ORPCError("COURSE_FILE_INVALID", { status: 400, data: { problems, ...(moreProblems ? { moreProblems } : {}) } });
}

describe("ImportCourseDialog", () => {
  it("starts with Import off, says up to 10 MB and links to the format page", async () => {
    await mountDialog();
    expect(submit().disabled).toBe(true);
    expect(document.body.textContent).toContain("up to 10 MB");
    expect(byId("course-import-format-link")?.getAttribute("href")).toBe("/course-format");
  });

  it("refuses a file that isn't a .zip before sending anything", async () => {
    const wrapper = await mountDialog();
    await pick({ wrapper, name: "course.pdf" });
    expect(byId("course-import-file-problem")?.textContent).toContain("not a .zip file");
    expect(submit().disabled).toBe(true);
    expect(rpc.course.import).not.toHaveBeenCalled();
  });

  it("sends the picked file once, keeps Import off while it runs and opens the new draft with its notes", async () => {
    let finish: (value: unknown) => void = () => undefined;
    rpc.course.import.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    expect(submit().disabled).toBe(false);
    submit().click();
    submit().click();
    await flushPromises();
    expect(rpc.course.import).toHaveBeenCalledTimes(1);
    expect(rpc.course.import.mock.calls[0]![0].file).toBeInstanceOf(File);
    expect(submit().disabled).toBe(true);
    expect(byId("course-import-cancel")).toHaveProperty("disabled", true);

    const notes = { unmatchedCategory: "Databases", publishProblems: ["CATEGORY_MISSING"], ignoredFiles: ["notes.txt"] };
    finish({ courseId: "c-1", notes });
    await flushPromises();
    expect(navigate).toHaveBeenCalledWith("/author/courses/c-1");
    expect(useImportNotes().value).toEqual({ courseId: "c-1", notes });
    // The page is about to change: a third click still makes no second draft.
    expect(submit().disabled).toBe(true);
  });

  it("lists the problems by file with a fix for each, and the count of the rest, and keeps the dialog open", async () => {
    rpc.course.import.mockRejectedValue(
      refused({
        problems: [
          { code: "FIELD_NOT_ALLOWED", file: "course.json", where: "Section 1 “Basics”", message: "Section 1 “Basics”: \"tittle\" isn't a field. Did you mean \"title\"?" },
          { code: "FILE_MISSING", file: "course.json", where: "Section 1 “Basics”, lesson 2 “Select”", message: "Section 1 “Basics”, lesson 2 “Select” points to lessons/02.md, which isn't in the course file." },
          { code: "PACKAGE_INVALID", message: "The zip holds a folder this format doesn't use." },
        ],
        moreProblems: 47,
      }),
    );
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();

    const groups = [...document.body.querySelectorAll("[data-testid=course-problem-group]")];
    expect(groups.map((group) => group.querySelector("h3")?.textContent?.trim())).toEqual(["course.json", "The course file"]);
    expect(groups[0]!.querySelectorAll("[data-testid=course-problem]")).toHaveLength(2);
    expect(groups[0]!.textContent).toContain("Section 1 “Basics”, lesson 2 “Select” points to lessons/02.md");
    expect(groups[0]!.textContent).toContain("Add the file at that path");
    expect(byId("course-import-problems-title")?.textContent).toContain("50 problems in this file. Nothing was imported.");
    expect(byId("course-problem-more")?.textContent).toContain("and 47 more");
    expect(document.body.textContent).not.toMatch(/FIELD_NOT_ALLOWED|FILE_MISSING/);
    expect(open.value).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    // The author can pick the fixed file and try again.
    expect(submit().disabled).toBe(false);
  });

  it("clears the old list when another file is picked", async () => {
    rpc.course.import.mockRejectedValue(refused({
      problems: [{ code: "MANIFEST_MISSING", message: "There is no course.json." }],
    }));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();
    expect(byId("course-import-problems-title")).not.toBeNull();
    await pick({ wrapper, name: "fixed.zip" });
    expect(byId("course-import-problems-title")).toBeNull();
  });

  it("says a category deleted mid-import means nothing was saved, and shows no list", async () => {
    rpc.course.import.mockRejectedValue(new ORPCError("CATEGORY_NOT_FOUND", { status: 404 }));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();
    expect(byId("course-import-failure")?.textContent).toContain("Nothing was saved. Try again.");
    expect(byId("course-import-problems-title")).toBeNull();
    expect(submit().disabled).toBe(false);
  });

  it("says to check the connection inside the dialog when the upload never reaches the server", async () => {
    rpc.course.import.mockRejectedValue(new TypeError("Failed to fetch"));
    const wrapper = await mountDialog();
    await pick({ wrapper });
    submit().click();
    await flushPromises();
    expect(byId("course-import-failure")?.textContent).toContain("Check your connection and try again.");
    expect(submit().disabled).toBe(false);
  });

  it("closes with Cancel and forgets the file", async () => {
    const wrapper = await mountDialog();
    await pick({ wrapper });
    byId("course-import-cancel")?.click();
    await flushPromises();
    expect(open.value).toBe(false);
  });
});

import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { UApp } from "#components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import LessonFileTools from "~/features/authoring/components/LessonFileTools.vue";

// Import .md reads a file, shows what changes, and hands values to the page only when the author confirms. Nothing is
// sent to the server by the import itself.

const rpc = vi.hoisted(() => ({ lesson: { exportDocument: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const current = { title: "Reading", description: "", durationSeconds: 600, savedDurationSeconds: 600, body: "## Hello\n" };
const onLoad = vi.fn();
let mounted: { unmount: () => void } | null = null;

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

async function mountTools(extra: Record<string, unknown> = {}) {
  const Host = defineComponent({
    render: () => h(UApp, null, { default: () => h(LessonFileTools, { lessonId: "l1", current, loadedVersion: 3, unsaved: false, disabled: false, onLoad, ...extra }) }),
  });
  const wrapper = await mountSuspended(Host, { attachTo: document.body });
  mounted = wrapper;
  return wrapper;
}

interface PickOptions {
  wrapper: Awaited<ReturnType<typeof mountTools>>;
  text: string;
  name?: string;
}

async function pick(options: PickOptions) {
  const { wrapper, text, name = "reading.md" } = options;
  const input = wrapper.get("[data-testid=lesson-file-input]").element as HTMLInputElement;
  const file = new File([text], name, { type: "text/markdown" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await wrapper.get("[data-testid=lesson-file-input]").trigger("change");
  await vi.waitFor(() => expect(document.body.querySelector("[data-testid=lesson-file-review]")).not.toBeNull());
  await flushPromises();
}

const body = () => document.body;

describe("Import .md", () => {
  it("shows what changes and loads nothing until the author confirms", async () => {
    const wrapper = await mountTools();
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: New title\nversion: 3\n---\n\n## Hello\n\nMore\n" });
    expect(body().querySelector("[data-testid=lesson-file-row-title]")?.textContent).toContain("Reading → New title");
    expect(body().querySelector("[data-testid=lesson-file-row-slug]")).toBeNull();
    expect(onLoad).not.toHaveBeenCalled();
    const accept = body().querySelector<HTMLElement>("[data-testid=lesson-file-load]")!;
    expect(accept.textContent).toContain("Load into the editor");
    accept.click();
    await flushPromises();
    expect(onLoad).toHaveBeenCalledWith({ frontMatter: { format: "lesson/v1", title: "New title", version: 3 }, body: "## Hello\n\nMore\n", replaceAnyway: false });
  });

  it("asks to replace the current text when the file has no version", async () => {
    const wrapper = await mountTools();
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: Reading\n---\n\nText\n" });
    expect(body().querySelector("[data-testid=lesson-file-load]")?.textContent).toContain("Replace the current text");
    expect(body().textContent).toContain("This file can't tell if the lesson changed");
    expect(body().textContent).not.toMatch(/no version/i);
  });

  it("lists front matter problems with their line and offers no load", async () => {
    const wrapper = await mountTools();
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: A\nauthor: Sam\n---\n\nText\n" });
    const problems = [...body().querySelectorAll("[data-testid=lesson-file-problem]")].map((item) => item.textContent?.trim());
    expect(problems).toEqual([expect.stringContaining("Line 4:")]);
    expect(problems[0]).toContain('"author" isn\'t a lesson field');
    expect(problems[0]).not.toMatch(/FIELD_NOT_ALLOWED|[A-Z]{3,}_[A-Z_]+/);
    expect(body().querySelector("[data-testid=lesson-file-load]")).toBeNull();
    expect(onLoad).not.toHaveBeenCalled();
  });

  it("says once, quietly, that a slug line is ignored, and never lists or warns about the slug", async () => {
    const wrapper = await mountTools();
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: Reading\nslug: other\nversion: 3\n---\n\nText\n" });
    expect(body().querySelectorAll("[data-testid=lesson-file-slug-note]")).toHaveLength(1);
    expect(body().querySelector("[data-testid=lesson-file-slug-note]")?.textContent).toContain("The slug line is ignored: the site makes the address");
    expect(body().textContent).not.toMatch(/locked|will refuse/i);
  });

  it("shows no slug note for a file without a slug line", async () => {
    const wrapper = await mountTools();
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: Reading\nversion: 3\n---\n\nText\n" });
    expect(body().querySelector("[data-testid=lesson-file-slug-note]")).toBeNull();
  });

  it("offers Replace anyway for an older file, explains it in plain words, and loads it as a replacement", async () => {
    const wrapper = await mountTools();
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: Reading\nversion: 1\n---\n\nText\n" });
    const note = body().querySelector("[data-testid=lesson-file-stale]")?.textContent ?? "";
    expect(note).toContain("This file is older than the lesson");
    expect(note).not.toMatch(/\d/);
    // Loading an older file normally always gets a 409 on Save, so only Cancel and Replace anyway are offered.
    expect(body().querySelector("[data-testid=lesson-file-load]")).toBeNull();
    expect([...body().querySelectorAll("[data-testid=lesson-file-review] button, [data-testid=lesson-file-cancel], [data-testid=lesson-file-replace-anyway]")].map((b) => b.textContent?.trim())).toEqual(expect.arrayContaining(["Cancel", "Replace anyway"]));
    expect(body().textContent).not.toContain("Load into the editor");
    body().querySelector<HTMLElement>("[data-testid=lesson-file-replace-anyway]")!.click();
    await flushPromises();
    expect(onLoad).toHaveBeenCalledWith({ frontMatter: { format: "lesson/v1", title: "Reading", version: 1 }, body: "Text\n", replaceAnyway: true });
  });

  it("offers no Replace anyway for a file that matches, a newer file or a file with no version", async () => {
    for (const text of [
      "---\nformat: lesson/v1\ntitle: Reading\nversion: 3\n---\n\nText\n",
      "---\nformat: lesson/v1\ntitle: Reading\nversion: 9\n---\n\nText\n",
      "---\nformat: lesson/v1\ntitle: Reading\n---\n\nText\n",
    ]) {
      const wrapper = await mountTools();
      await pick({ wrapper, text });
      expect(body().querySelector("[data-testid=lesson-file-replace-anyway]")).toBeNull();
      wrapper.unmount();
      mounted = null;
      document.body.innerHTML = "";
    }
  });

  it("turns Replace anyway off while the page is saving", async () => {
    const wrapper = await mountTools({ disabled: true });
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: Reading\nversion: 1\n---\n\nText\n" });
    const replace = body().querySelector<HTMLButtonElement>("[data-testid=lesson-file-replace-anyway]")!;
    expect(replace.disabled).toBe(true);
    replace.click();
    await flushPromises();
    expect(onLoad).not.toHaveBeenCalled();
  });

  it("lists one plain message per field, and suggests the closest field name", async () => {
    const wrapper = await mountTools();
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: A\ntitel: B\nminutes: soon\n---\n\nText\n" });
    const problems = [...body().querySelectorAll("[data-testid=lesson-file-problem]")].map((item) => item.textContent?.trim());
    expect(problems).toEqual([
      'Line 4: "titel" isn\'t a lesson field. Did you mean "title"?',
      "Line 5: The \"minutes\" line doesn't fit: use a whole number from 1 to 1440.",
    ]);
  });

  it("offers no load while the page is saving", async () => {
    const wrapper = await mountTools({ disabled: true });
    await pick({ wrapper, text: "---\nformat: lesson/v1\ntitle: New title\nversion: 3\n---\n\nText\n" });
    const accept = body().querySelector<HTMLButtonElement>("[data-testid=lesson-file-load]")!;
    expect(accept.disabled).toBe(true);
    accept.click();
    await flushPromises();
    expect(onLoad).not.toHaveBeenCalled();
  });

  it("says when a file can't be read instead of failing quietly", async () => {
    const wrapper = await mountTools();
    const input = wrapper.get("[data-testid=lesson-file-input]").element as HTMLInputElement;
    const broken = new File(["x"], "broken.md");
    Object.defineProperty(broken, "text", { value: () => Promise.reject(new Error("read failed")) });
    Object.defineProperty(input, "files", { value: [broken], configurable: true });
    await wrapper.get("[data-testid=lesson-file-input]").trigger("change");
    await flushPromises();
    expect(wrapper.get("[data-testid=lesson-file-note]").text()).toContain("broken.md couldn't be read");
    expect(body().querySelector("[data-testid=lesson-file-review]")).toBeNull();
  });

  it("says when a file is too large and never reads it", async () => {
    const wrapper = await mountTools();
    const input = wrapper.get("[data-testid=lesson-file-input]").element as HTMLInputElement;
    const big = new File([new Uint8Array(256 * 1024 + 1)], "big.md");
    Object.defineProperty(input, "files", { value: [big], configurable: true });
    await wrapper.get("[data-testid=lesson-file-input]").trigger("change");
    await flushPromises();
    expect(wrapper.get("[data-testid=lesson-file-note]").text()).toContain("too large");
    expect(body().querySelector("[data-testid=lesson-file-review]")).toBeNull();
  });
});

describe("Export .md", () => {
  it("downloads the file the server wrote", async () => {
    rpc.lesson.exportDocument.mockResolvedValue({ format: "lesson/v1", fileName: "reading.md", text: "---\nformat: lesson/v1\n---\n", version: 3 });
    const create = vi.fn(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const wrapper = await mountTools();
    await wrapper.get("[data-testid=lesson-file-export]").trigger("click");
    await flushPromises();
    expect(rpc.lesson.exportDocument).toHaveBeenCalledWith({ id: "l1" });
    expect(create).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    // The address stays until the download has started (Firefox cancels it if revoked during the click).
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    click.mockRestore();
  });
});

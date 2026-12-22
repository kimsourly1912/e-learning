import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import type { Editor } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { UApp } from "#components";
import LessonBodyEditor from "~/features/authoring/components/LessonBodyEditor.vue";

// Every way a picture gets into a lesson (decisions 0061, 0076), in the real editor: what is sent was drawn here, never
// the picked file, and only one file chosen with the Upload button opens the picture editor. Cropper, the image decoder,
// the canvas and the server are stand-ins: the crop's sums are tested in crop.test.ts, and a real browser draws it in
// test/e2e/visual-editor.spec.ts.

const rpc = vi.hoisted(() => ({ lesson: { previewDocument: vi.fn(), uploadImage: vi.fn(), addImageFromLink: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const cropper = vi.hoisted(() => ({ canvas: null as unknown as HTMLElement, selection: null as unknown as HTMLElement }));
vi.mock("cropperjs", () => ({
  // Called with `new`, so not an arrow.
  Cropper: vi.fn(function fakeCropper() {
    const image = Object.assign(new EventTarget(), { $ready: async () => {}, $setTransform: () => {} });
    cropper.canvas = document.createElement("div");
    cropper.selection = Object.assign(document.createElement("div"), { $change: () => {} });
    return { getCropperCanvas: () => cropper.canvas, getCropperImage: () => image, getCropperSelection: () => cropper.selection, destroy: () => {} };
  }),
}));

const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const HIDDEN = "Exif GPS 11.55,104.92";
const NEW_SRC = "/files/lessons/new.webp";
const COPY_SRC = "/files/lessons/copy.jpg";

let encoded = 0;
const load = vi.fn<(src: string) => Promise<Response>>();

beforeEach(() => {
  encoded = 0;
  rpc.lesson.uploadImage.mockReset().mockResolvedValue({ src: NEW_SRC });
  rpc.lesson.addImageFromLink.mockReset().mockResolvedValue({ src: COPY_SRC });
  load.mockReset().mockImplementation(async () => new Response(HIDDEN, { headers: { "content-type": "image/jpeg" } }));
  vi.stubGlobal("fetch", load);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1600, height: 1200, close: vi.fn() })));
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,");
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((...[done, type]) => {
    encoded += 1;
    done(new Blob(["drawn"], { type }));
  });
  // The editor's box: 400 × 300 inside the margin.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(432);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(332);
});
const mounted: { unmount: () => void }[] = [];
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function open(text = "Some text.\n") {
  // Inside UApp, as in the app: the toolbar's tooltips need it.
  const host = defineComponent({ setup: () => () => h(UApp, null, { default: () => h(LessonBodyEditor, { lessonId: LESSON_ID, modelValue: text }) }) });
  const wrapper = await mountSuspended(host, { attachTo: document.body });
  mounted.push(wrapper);
  await vi.waitFor(() => expect(document.body.querySelector("[data-testid=lesson-body-loading]")).toBeNull(), { timeout: 5000 });
  await flushPromises();
  const editor = (document.body.querySelector(".tiptap") as unknown as { editor: Editor }).editor;
  return { wrapper, editor };
}

function element<T extends Element = HTMLElement>(selector: string) {
  return document.body.querySelector<T>(selector);
}
async function appears<T extends Element = HTMLElement>(selector: string) {
  return vi.waitFor(() => {
    const found = element<T>(selector);
    if (!found) throw new Error(`No ${selector}`);
    return found;
  });
}
const byId = (testid: string) => element<HTMLButtonElement>(`[data-testid=${testid}]`);

function photo(name = "photo.jpg") {
  return new File([HIDDEN], name, { type: "image/jpeg" });
}

interface ChooseOptions {
  input: HTMLInputElement;
  files: File[];
}
async function choose(options: ChooseOptions) {
  const { input, files } = options;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await flushPromises();
}

async function addCard(editor: Editor) {
  editor.commands.insertContentAt(editor.state.doc.content.size, { type: "imageUpload", attrs: { id: "card" } });
  return appears<HTMLInputElement>("[data-testid=image-upload] input[type=file]");
}

/** Waits until the picture editor is ready, then presses one of its buttons. */
async function press(testid: "picture-save" | "picture-as-is" | "picture-cancel") {
  await vi.waitFor(() => expect(byId("picture-save")?.disabled).toBe(false));
  byId(testid)!.click();
  await flushPromises();
}
const dialogGone = () => vi.waitFor(() => expect(byId("picture-editor")).toBeNull());

function images(editor: Editor) {
  const found: Record<string, unknown>[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === "image") found.push({ ...node.attrs });
  });
  return found;
}

/** What was sent: always a picture drawn here, without what the file carried. */
async function expectDrawnOnly(count = 1) {
  await vi.waitFor(() => expect(rpc.lesson.uploadImage).toHaveBeenCalledTimes(count));
  for (const [{ file }] of rpc.lesson.uploadImage.mock.calls as [{ file: File }][]) {
    expect(await file.text()).toBe("drawn");
  }
}

async function openReplace() {
  (await appears<HTMLButtonElement>("[data-testid=image-actions] button")).click();
  return appears<HTMLInputElement>("[role=dialog] [data-testid=image-source] input[type=file]");
}

const WITH_IMAGE = "![A chart](/files/lessons/old.png \"Photo by Ana\"){width=\"60\"}\n";
const TABLE = "| a | b |\n| - | - |\n| c | d |\n";

function intoCell(editor: Editor) {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.isText && node.text === "c") at = pos + 1;
  });
  editor.commands.setTextSelection(at);
}

describe("a lesson picture is never sent as picked", () => {
  it.each(["picture-save", "picture-as-is"] as const)("chosen in a new card, then %s", async (button) => {
    const { editor } = await open();
    await choose({ input: await addCard(editor), files: [photo()] });
    expect(byId("image-uploading")).toBeNull();
    await press(button);
    await expectDrawnOnly();
    await vi.waitFor(() => expect(images(editor)).toMatchObject([{ src: NEW_SRC, alt: "photo" }]));
    // Drawn once, in the picture editor: not again on the way out.
    expect(encoded).toBe(1);
  });

  it("pasted or dropped on the text, with no picture editor", async () => {
    const { editor } = await open();
    const paste = { clipboardData: { files: [photo()], getData: () => "" } } as unknown as ClipboardEvent;
    editor.view.someProp("handlePaste", (handle) => handle(editor.view, paste, Slice.empty));
    await expectDrawnOnly();
    const drop = { dataTransfer: { files: [photo()] }, clientX: 0, clientY: 0 } as unknown as DragEvent;
    vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos: 1, inside: -1, affinity: 1 });
    editor.view.someProp("handleDrop", (handle) => handle(editor.view, drop, Slice.empty, false));
    await expectDrawnOnly(2);
    expect(byId("picture-editor")).toBeNull();
  });

  it("pasted or dropped on the card, or chosen two at once, with no picture editor", async () => {
    const { editor } = await open();
    await addCard(editor);
    const card = element("[data-testid=image-upload] [data-testid=image-source]")!;
    const paste = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { files: [photo()] } });
    card.dispatchEvent(paste);
    await expectDrawnOnly();
    await addCard(editor);
    const drop = Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer: { types: ["Files"], files: [photo()] } });
    element("[data-testid=image-upload] [data-testid=image-source]")!.dispatchEvent(drop);
    await expectDrawnOnly(2);
    await choose({ input: await addCard(editor), files: [photo("a.jpg"), photo("b.jpg")] });
    await expectDrawnOnly(4);
    expect(byId("picture-editor")).toBeNull();
  });

  it("chosen in Replace: the popover closes, then the picture editor's result takes the old one's place", async () => {
    const { editor } = await open(WITH_IMAGE);
    await choose({ input: await openReplace(), files: [photo()] });
    await appears("[data-testid=picture-editor]");
    expect(element("[data-testid=image-source]")).toBeNull();
    await press("picture-save");
    await expectDrawnOnly();
    await vi.waitFor(() => expect(images(editor)).toMatchObject([{ src: NEW_SRC, alt: "photo", width: "60" }]));
  });

  it("chosen for a table cell", async () => {
    const { editor } = await open(TABLE);
    intoCell(editor);
    await choose({ input: element<HTMLInputElement>("[data-testid=visual-image-input]")!, files: [photo()] });
    await press("picture-as-is");
    await expectDrawnOnly();
    await vi.waitFor(() => expect(images(editor)).toMatchObject([{ src: NEW_SRC }]));
    expect(editor.getJSON().content?.[0]?.type).toBe("table");
  });

  it("from a link: the server's copy is drawn again, and only the new picture's address is used", async () => {
    const { editor } = await open();
    await addCard(editor);
    element<HTMLElement>("[data-testid=image-upload] [role=tab]:nth-of-type(2)")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    const link = await appears<HTMLInputElement>("[data-testid=image-upload] input[aria-label='Link to a picture']");
    link.value = "https://example.com/rocks.jpg";
    link.dispatchEvent(new Event("input", { bubbles: true }));
    link.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await expectDrawnOnly();
    expect(load).toHaveBeenCalledWith(COPY_SRC);
    await vi.waitFor(() => expect(images(editor)).toMatchObject([{ src: NEW_SRC, alt: "rocks" }]));
    expect(byId("picture-editor")).toBeNull();
  });

  it.each([
    { name: "can't be fetched", fail: () => load.mockResolvedValue(new Response(null, { status: 404 })), message: "The picture at this link couldn't be prepared" },
    { name: "can't be drawn", fail: () => vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("damaged")))), message: "This picture can't be opened" },
  ])("from a link whose copy $name: says so, and never uses the copy", async ({ fail, message }) => {
    fail();
    const { editor } = await open();
    await addCard(editor);
    element<HTMLElement>("[data-testid=image-upload] [role=tab]:nth-of-type(2)")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    const link = await appears<HTMLInputElement>("[data-testid=image-upload] input[aria-label='Link to a picture']");
    link.value = "https://example.com/rocks.jpg";
    link.dispatchEvent(new Event("input", { bubbles: true }));
    link.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(byId("image-upload-error")?.textContent).toContain(message));
    expect(rpc.lesson.uploadImage).not.toHaveBeenCalled();
    expect(images(editor)).toEqual([]);
  });

  it("of another type: no picture editor, today's message in the card, nothing sent", async () => {
    const { editor } = await open();
    await choose({ input: await addCard(editor), files: [new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })] });
    await vi.waitFor(() => expect(byId("image-upload-error")?.textContent).toContain("This file type is not allowed. Choose a PNG, JPEG or WebP image."));
    expect(byId("picture-editor")).toBeNull();
    expect(rpc.lesson.uploadImage).not.toHaveBeenCalled();
  });
});

describe("Cancel in the picture editor", () => {
  it("leaves a new card empty", async () => {
    const { editor } = await open();
    await choose({ input: await addCard(editor), files: [photo()] });
    await press("picture-cancel");
    await dialogGone();
    expect(element("[data-testid=image-upload] [data-testid=image-drop]")?.textContent).toContain("Drop pictures here");
    expect(rpc.lesson.uploadImage).not.toHaveBeenCalled();
  });

  it("leaves the old picture, with the focus back on Replace", async () => {
    const { editor } = await open(WITH_IMAGE);
    const before = images(editor);
    await choose({ input: await openReplace(), files: [photo()] });
    await press("picture-cancel");
    await dialogGone();
    expect(images(editor)).toEqual(before);
    expect(rpc.lesson.uploadImage).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe("Replace"));
  });

  it("leaves a table cell as it was", async () => {
    const { editor } = await open(TABLE);
    intoCell(editor);
    const before = editor.getJSON();
    await choose({ input: element<HTMLInputElement>("[data-testid=visual-image-input]")!, files: [photo()] });
    await press("picture-cancel");
    await dialogGone();
    expect(editor.getJSON()).toEqual(before);
    expect(rpc.lesson.uploadImage).not.toHaveBeenCalled();
  });

  it("is the answer when the page is left with the editor open", async () => {
    const { wrapper, editor } = await open();
    await choose({ input: await addCard(editor), files: [photo()] });
    await appears("[data-testid=picture-editor]");
    wrapper.unmount();
    await flushPromises();
    expect(rpc.lesson.uploadImage).not.toHaveBeenCalled();
  });
});

describe("Edit on a picture", () => {
  it("opens the stored picture and changes only its address, in one undo step", async () => {
    const { editor } = await open(WITH_IMAGE);
    const [before] = images(editor);
    byId("image-edit")!.click();
    await appears("[data-testid=picture-editor]");
    expect(load).toHaveBeenCalledWith("/files/lessons/old.png");
    expect(byId("picture-save")?.textContent).toContain("Save picture");
    await press("picture-save");
    await expectDrawnOnly();
    await vi.waitFor(() => expect(images(editor)).toEqual([{ ...before, src: NEW_SRC }]));
    editor.commands.undo();
    expect(images(editor)).toEqual([before]);
  });

  it("says so where Replace does when the picture can't be loaded, and keeps it", async () => {
    load.mockResolvedValue(new Response(null, { status: 404 }));
    const { editor } = await open(WITH_IMAGE);
    const before = images(editor);
    byId("image-edit")!.click();
    await vi.waitFor(() => expect(byId("image-replace-error")?.textContent).toContain("The picture couldn't be loaded."));
    expect(images(editor)).toEqual(before);
    expect(byId("picture-editor")).toBeNull();
  });
});

describe("the free frame in the picture editor", () => {
  const size = () => byId("picture-size")?.textContent?.trim();

  async function openEditor() {
    const { editor } = await open();
    await choose({ input: await addCard(editor), files: [photo()] });
    await vi.waitFor(() => expect(byId("picture-save")?.disabled).toBe(false));
  }

  function drag(options: { action: string; pressed: Element; to: object }) {
    const { action, pressed, to } = options;
    cropper.canvas.dispatchEvent(new CustomEvent("actionstart", { detail: { action, relatedEvent: { target: pressed } } }));
    cropper.selection.dispatchEvent(new CustomEvent("change", { cancelable: true, detail: to }));
  }

  it("starts around the whole picture, takes a shape, and follows a handle and the keys", async () => {
    await openEditor();
    expect(size()).toBe("Result: 1600 × 1200 pixels");
    expect(element("[data-testid=picture-blurry]")).toBeNull();
    const shapes = [...document.body.querySelectorAll<HTMLButtonElement>("[data-testid=picture-shape]")];
    expect(shapes.map((one) => [one.textContent?.trim(), one.getAttribute("aria-pressed")])).toEqual([["Free", "true"], ["16:9", "false"], ["4:3", "false"], ["1:1", "false"]]);
    shapes[3]!.click();
    await flushPromises();
    expect(size()).toBe("Result: 1200 × 1200 pixels");
    shapes[0]!.click();
    // The frame is at 66, 16 and 300 × 300: its right edge is dragged 100 screen pixels in.
    drag({ action: "e-resize", pressed: cropper.selection, to: { x: 66, y: 16, width: 200, height: 300 } });
    await flushPromises();
    expect(size()).toBe("Result: 800 × 1200 pixels");
    const area = element("[data-testid=picture-area]")!;
    area.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true }));
    await flushPromises();
    expect(size()).toBe("Result: 760 × 1200 pixels");
  });

  it("is not moved by a drag that moves the picture behind it", async () => {
    await openEditor();
    drag({ action: "move", pressed: document.body, to: { x: 0, y: 0, width: 50, height: 50 } });
    await flushPromises();
    expect(size()).toBe("Result: 1600 × 1200 pixels");
  });
});

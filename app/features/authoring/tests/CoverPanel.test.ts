import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CoverPanel from "~/features/authoring/components/CoverPanel.vue";

// A picked picture opens in the picture editor, and only what the editor draws is handed to the page, never the picked
// file. A wrong type never opens it. Cropper, the image decoder and the canvas are stand-ins: what the crop
// looks like is tested in crop.test.ts and, in a real browser, in test/e2e/cover-editor.spec.ts.

const cropper = vi.hoisted(() => ({ destroyed: 0 }));
vi.mock("cropperjs", () => ({
  // Called with `new`, so not an arrow.
  Cropper: vi.fn(function fakeCropper() {
    const image = Object.assign(new EventTarget(), { $ready: async () => {}, $setTransform: () => {} });
    const selection = { style: {}, $change: () => {} };
    return { getCropperImage: () => image, getCropperSelection: () => selection, destroy: () => void (cropper.destroyed += 1) };
  }),
}));

const open = vi.fn(async () => ({ width: 1600, height: 1200, close: vi.fn() }));

beforeEach(() => {
  cropper.destroyed = 0;
  vi.stubGlobal("createImageBitmap", open);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,");
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((...[done, type]) => done(new Blob(["cropped"], { type })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function fileOf(options: { type: string; bytes?: number }) {
  const { type, bytes = 10 } = options;
  return new File([new Uint8Array(bytes)], "cover", { type });
}

/** The editor's dialog is teleported to the body. */
function button(testid: string) {
  return document.body.querySelector<HTMLButtonElement>(`[data-testid=${testid}]`);
}

const editorShown = () => !!button("picture-editor");

async function openPanel(props: { coverUrl?: string; saving?: "upload" | "remove"; readOnly?: boolean } = {}) {
  const wrapper = await mountSuspended(CoverPanel, { props: { coverUrl: null, saving: null, ...props }, attachTo: document.body });
  const pick = async (file: File) => {
    const input = wrapper.get("input[type=file]");
    Object.defineProperty(input.element, "files", { value: [file], configurable: true });
    await input.trigger("change");
    await flushPromises();
  };
  return { wrapper, pick };
}

/** Waits for the dialog to open and Cropper to start. */
async function ready() {
  await vi.waitFor(() => expect(button("picture-save")?.disabled).toBe(false));
}

describe("CoverPanel", () => {
  it("opens the editor for a picked picture of any size, and sends nothing yet", async () => {
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ type: "image/jpeg", bytes: 3 * 1024 * 1024 }));
    await ready();
    expect(document.body.textContent).toContain("Result: 1280 × 720 pixels");
    expect(wrapper.emitted("pick")).toBeUndefined();
    expect(wrapper.find("[data-testid=cover-error]").exists()).toBe(false);
    expect(wrapper.text()).toContain("You can crop it next.");
  });

  it("sends nothing on Cancel, and removes Cropper", async () => {
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ type: "image/png" }));
    await ready();
    button("picture-cancel")!.click();
    await vi.waitFor(() => expect(editorShown()).toBe(false));
    await vi.waitFor(() => expect(cropper.destroyed).toBe(1));
    expect(wrapper.emitted("pick")).toBeUndefined();
  });

  it("sends one cropped file on Save", async () => {
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ type: "image/jpeg" }));
    await ready();
    button("picture-save")!.click();
    await vi.waitFor(() => expect(wrapper.emitted("pick")).toHaveLength(1));
    const sent = wrapper.emitted("pick")![0]![0] as File;
    expect([sent.name, sent.type]).toEqual(["cover", "image/webp"]);
    await vi.waitFor(() => expect(editorShown()).toBe(false));
  });

  it("never sends the picked file, also with Use as it is", async () => {
    const { wrapper, pick } = await openPanel();
    const file = new File(["\xFF\xD8\xFF\xE1 Exif GPS 11.55,104.92"], "photo.jpg", { type: "image/jpeg" });
    await pick(file);
    await ready();
    button("picture-as-is")!.click();
    await vi.waitFor(() => expect(wrapper.emitted("pick")).toHaveLength(1));
    const sent = wrapper.emitted("pick")![0]![0] as File;
    expect(sent).not.toBe(file);
    expect(await sent.text()).not.toContain("GPS");
  });

  it("sends nothing when cancelled while the picture is still being made", async () => {
    let finish = () => {};
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((...[done, type]) => {
      finish = () => done(new Blob(["cropped"], { type }));
    });
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ type: "image/jpeg" }));
    await ready();
    button("picture-as-is")!.click();
    await flushPromises();
    // The test DOM has no animations, so the dialog would be gone at once. A browser's takes a moment: give it one that
    // never ends.
    const styleOf = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const style = styleOf(element);
      return new Proxy(style, { get: (...[target, key]) => (key === "animationName" ? "closing" : Reflect.get(target, key)) });
    });
    button("picture-cancel")!.click();
    await flushPromises();
    // The picture is ready while the dialog is still closing: not released yet.
    finish();
    await flushPromises();
    expect(cropper.destroyed).toBe(0);
    expect(wrapper.emitted("pick")).toBeUndefined();
    wrapper.unmount();
  });

  it("says so for a picture that can't be opened", async () => {
    open.mockRejectedValueOnce(new Error("damaged"));
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ type: "image/png" }));
    await vi.waitFor(() => expect(button("picture-failure")?.textContent)
      .toContain("This picture can't be opened. It may be damaged: choose another one."));
    expect(button("picture-save")?.disabled).toBe(true);
    expect(button("picture-as-is")?.disabled).toBe(true);
    expect(wrapper.emitted("pick")).toBeUndefined();
  });

  it("never opens the editor for a file of another type", async () => {
    const { wrapper, pick } = await openPanel();
    await pick(fileOf({ type: "image/svg+xml" }));
    await vi.waitFor(() => expect(wrapper.get("[data-testid=cover-error]").text())
      .toBe("This file type is not allowed. Choose a PNG, JPEG or WebP image."));
    expect(editorShown()).toBe(false);
    expect(wrapper.emitted("pick")).toBeUndefined();
  });

  it("opens a moving WebP like any picture, and says it becomes a still one", async () => {
    const { wrapper, pick } = await openPanel();
    await pick(new File(["RIFF\0\0\0\0WEBPVP8X\n\0\0\0", new Uint8Array([2, 0, 0, 0])], "cover", { type: "image/webp" }));
    await ready();
    expect(document.body.textContent).toContain("A moving picture becomes a still one.");
    expect(wrapper.emitted("pick")).toBeUndefined();
  });

  it("loads the current cover into the editor on Edit", async () => {
    const load = vi.fn(async () => new Response(new Blob(["cover"], { type: "image/png" }), { headers: { "content-type": "image/png" } }));
    vi.stubGlobal("fetch", load);
    const { wrapper } = await openPanel({ coverUrl: "/files/covers/a.png" });
    await wrapper.get("[data-testid=cover-edit]").trigger("click");
    await ready();
    expect(load).toHaveBeenCalledWith("/files/covers/a.png");
    const [file] = open.mock.calls.at(-1) as unknown as [File];
    expect([file.name, file.type]).toEqual(["a.png", "image/png"]);
    expect(wrapper.emitted("pick")).toBeUndefined();
  });

  it("says when the current cover can't be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    const { wrapper } = await openPanel({ coverUrl: "/files/covers/a.png" });
    await wrapper.get("[data-testid=cover-edit]").trigger("click");
    await vi.waitFor(() => expect(wrapper.get("[data-testid=cover-error]").text())
      .toBe("The cover couldn't be loaded. Check your connection and try again."));
    expect(editorShown()).toBe(false);
  });

  it("turns every button off while the cover is being saved", async () => {
    const { wrapper } = await openPanel({ coverUrl: "/files/covers/a.png", saving: "remove" });
    const buttons = wrapper.findAll("button");
    expect(buttons.map((one) => one.text())).toEqual(["Replace", "Edit", "Remove"]);
    for (const one of buttons) expect(one.attributes("disabled")).toBeDefined();
  });

  it("has no buttons when read-only", async () => {
    const { wrapper } = await openPanel({ coverUrl: "/files/covers/a.png", readOnly: true });
    expect(wrapper.findAll("button")).toEqual([]);
  });
});

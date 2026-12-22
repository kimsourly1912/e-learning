import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cropImage, shrinkImage } from "~/features/authoring/utils/shrink-image";

// What the editor's export and `shrinkImage` make of a picture. The browser's decoder and canvas are stand-ins: a
// "browser" says which types it can write and how large each comes out.

let written: { type: string; width: number; height: number }[] = [];
const close = vi.fn();

interface Browser {
  /** The size of the encoded picture, by the type asked for and the canvas width. */
  bytes: (type: string, width: number) => number;
  /** False in Safari: asked for WebP, it writes a PNG. */
  writesWebp?: boolean;
}

function browser(options: Browser) {
  const { bytes, writesWebp = true } = options;
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 4000, height: 3000, close })));
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, ...[done, type = "image/png"]) {
    const made = type === "image/webp" && !writesWebp ? "image/png" : type;
    written.push({ type, width: this.width, height: this.height });
    done(new Blob([new Uint8Array(bytes(made, this.width))], { type: made }));
  });
}

const MAX = 1000;
const rect = { x: 0, y: 0, width: 3200, height: 1800 };

function picture(options: { type: string; size?: number }) {
  const { type, size = 10 } = options;
  return new File([new Uint8Array(size)], "picture", { type });
}

function crop(file: File) {
  return cropImage({ file, bitmap: { width: 4000, height: 3000, close }, turns: 0, rect, maxBytes: MAX });
}

beforeEach(() => {
  written = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cropImage", () => {
  it("keeps a PNG a PNG when it fits, at most 2400 pixels wide", async () => {
    browser({ bytes: () => 100 });
    const out = await crop(picture({ type: "image/png" }));
    expect(out?.type).toBe("image/png");
    expect(written).toEqual([{ type: "image/png", width: 2400, height: 1350 }]);
  });

  it("makes a big PNG a WebP, smaller until it fits", async () => {
    browser({ bytes: (type, width) => (type === "image/png" || width > 2000 ? MAX + 1 : 100) });
    const out = await crop(picture({ type: "image/png" }));
    expect(out?.type).toBe("image/webp");
    expect(written.map((one) => [one.type, one.width])).toEqual([["image/png", 2400], ["image/webp", 2400], ["image/webp", 1800]]);
  });

  it.each(["image/jpeg", "image/webp"])("makes a %s picture a WebP", async (type) => {
    browser({ bytes: () => 100 });
    expect((await crop(picture({ type })))?.type).toBe("image/webp");
  });

  it("writes a JPEG from a JPEG where WebP can't be written (Safari)", async () => {
    browser({ bytes: () => 100, writesWebp: false });
    expect((await crop(picture({ type: "image/jpeg" })))?.type).toBe("image/jpeg");
  });

  it.each(["image/png", "image/webp"])("never makes a JPEG from a see-through %s (Safari)", async (type) => {
    browser({ bytes: (_made, width) => (width > 2000 ? MAX + 1 : 100), writesWebp: false });
    expect((await crop(picture({ type })))?.type).toBe("image/png");
    expect(written.map((one) => one.type)).not.toContain("image/jpeg");
  });

  it("is null when nothing small enough can be made", async () => {
    browser({ bytes: () => MAX + 1 });
    expect(await crop(picture({ type: "image/jpeg" }))).toBeNull();
  });
});

describe("shrinkImage", () => {
  it("gives back the file itself when it already fits", async () => {
    browser({ bytes: () => 100 });
    const file = picture({ type: "image/png" });
    expect(await shrinkImage({ file, maxBytes: MAX })).toBe(file);
    expect(written).toEqual([]);
  });

  it("makes a too large PNG a WebP without trying PNG, and closes the bitmap", async () => {
    browser({ bytes: () => 100 });
    close.mockClear();
    const out = await shrinkImage({ file: picture({ type: "image/png", size: MAX + 1 }), maxBytes: MAX });
    expect(out?.type).toBe("image/webp");
    expect(written).toEqual([{ type: "image/webp", width: 2400, height: 1800 }]);
    expect(close).toHaveBeenCalledOnce();
  });

  it("is null for a picture the browser can't open", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("damaged"))));
    expect(await shrinkImage({ file: picture({ type: "image/png", size: MAX + 1 }), maxBytes: MAX })).toBeNull();
  });
});

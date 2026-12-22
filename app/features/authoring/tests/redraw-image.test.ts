import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redrawImage, shrinkImage } from "~/features/authoring/utils/shrink-image";

// What the editor's redraw and `shrinkImage` make of a picture. The browser's decoder and canvas are stand-ins: a
// "browser" says which types it can write and how large each comes out.

let written: { type: string; width: number; height: number }[] = [];
const close = vi.fn();

interface Browser {
  /** The size of the encoded picture, by the type asked for and the canvas width. */
  bytes: (type: string, width: number) => number;
  /** False in Safari: asked for WebP, it writes a PNG. */
  writesWebp?: boolean;
  seeThrough?: boolean;
}

function browser(options: Browser) {
  const { bytes, writesWebp = true, seeThrough = false } = options;
  // One pixel stands for them all.
  const context = { scale: vi.fn(), translate: vi.fn(), rotate: vi.fn(), save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: [0, 0, 0, seeThrough ? 0 : 255] }) };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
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

const box = { maxWidth: 1280, maxHeight: 720, maxBytes: MAX };

function crop(file: File) {
  return redrawImage({ ...box, file, bitmap: { width: 4000, height: 3000, close }, rect });
}

beforeEach(() => {
  written = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("redrawImage", () => {
  it.each(["image/png", "image/jpeg", "image/webp"])("makes a %s picture a WebP of at most 1280 x 720", async (type) => {
    browser({ bytes: () => 100 });
    expect((await crop(picture({ type })))?.type).toBe("image/webp");
    expect(written).toEqual([{ type: "image/webp", width: 1280, height: 720 }]);
  });

  it("never gives back the picked file, so what a photo carries besides its pixels stays behind", async () => {
    browser({ bytes: () => 100 });
    close.mockClear();
    const file = new File(["\xFF\xD8\xFF\xE1 Exif GPS 11.55,104.92"], "photo.jpg", { type: "image/jpeg" });
    // No crop: the whole 4000 x 3000 picture, decoded here.
    const out = await redrawImage({ ...box, file });
    expect(out).not.toBe(file);
    expect(await out!.text()).not.toContain("GPS");
    expect(written).toEqual([{ type: "image/webp", width: 960, height: 720 }]);
    expect(close).toHaveBeenCalledOnce();
  });

  it("never enlarges", async () => {
    browser({ bytes: () => 100 });
    await redrawImage({ ...box, file: picture({ type: "image/png" }), bitmap: { width: 640, height: 360, close } });
    expect(written).toEqual([{ type: "image/webp", width: 640, height: 360 }]);
  });

  it("goes smaller until it fits", async () => {
    browser({ bytes: (_type, width) => (width > 1000 ? MAX + 1 : 100) });
    await crop(picture({ type: "image/png" }));
    expect(written.map((one) => one.width)).toEqual([1280, 960]);
  });

  it.each(["image/png", "image/jpeg", "image/webp"])("writes a JPEG from an opaque %s where WebP can't be written (Safari)", async (type) => {
    browser({ bytes: () => 100, writesWebp: false });
    expect((await crop(picture({ type })))?.type).toBe("image/jpeg");
  });

  it("never writes a PNG from a JPEG there: a photo has no see-through parts", async () => {
    browser({ bytes: () => 100, writesWebp: false, seeThrough: true });
    expect((await crop(picture({ type: "image/jpeg" })))?.type).toBe("image/jpeg");
  });

  it.each(["image/png", "image/webp"])("writes a PNG from a see-through %s there, never a JPEG", async (type) => {
    browser({ bytes: (_made, width) => (width > 1000 ? MAX + 1 : 100), writesWebp: false, seeThrough: true });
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

  it("writes a PNG where WebP can't be written, unless the source is a JPEG", async () => {
    browser({ bytes: () => 100, writesWebp: false });
    expect((await shrinkImage({ file: picture({ type: "image/png", size: MAX + 1 }), maxBytes: MAX }))?.type).toBe("image/png");
    expect((await shrinkImage({ file: picture({ type: "image/jpeg", size: MAX + 1 }), maxBytes: MAX }))?.type).toBe("image/jpeg");
  });

  it("is null for a picture the browser can't open", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => Promise.reject(new Error("damaged"))));
    expect(await shrinkImage({ file: picture({ type: "image/png", size: MAX + 1 }), maxBytes: MAX })).toBeNull();
  });
});

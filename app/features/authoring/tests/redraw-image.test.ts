import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LESSON_PICTURE, redrawImage } from "~/features/authoring/utils/shrink-image";

// What `redrawImage` makes of a picture, for a cover and for a lesson. The browser's decoder and canvas are stand-ins: a
// "browser" says which types it can write and how large each comes out.

let written: { type: string; width: number; height: number; quality?: number }[] = [];
const close = vi.fn();

interface Browser {
  /** The size of the encoded picture, by the type asked for and the canvas width. */
  bytes: (type: string, width: number) => number;
  /** False in Safari: asked for WebP, it writes a PNG. */
  writesWebp?: boolean;
  seeThrough?: boolean;
  /** The decoded picture's size. */
  width?: number;
  height?: number;
}

function browser(options: Browser) {
  const { bytes, writesWebp = true, seeThrough = false } = options;
  // One pixel stands for them all.
  const context = { scale: vi.fn(), translate: vi.fn(), rotate: vi.fn(), save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: [0, 0, 0, seeThrough ? 0 : 255] }) };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: options.width ?? 4000, height: options.height ?? 3000, close })));
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, ...[done, type = "image/png", quality]) {
    const made = type === "image/webp" && !writesWebp ? "image/png" : type;
    // Only the exact try's quality is kept: the usual one is the same everywhere.
    written.push({ type, width: this.width, height: this.height, ...(quality === 1 ? { quality } : {}) });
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

describe("redrawImage for a lesson (decision 0076)", () => {
  const screenshot = { width: 3000, height: 2000 };
  const lesson = (type: string) => redrawImage({ ...LESSON_PICTURE, file: picture({ type }) });
  const LIMIT = 400 * 1024;

  it.each(["image/png", "image/webp"])("keeps an exact copy of a %s up to 2,400 wide when it fits 400 KB", async (type) => {
    browser({ ...screenshot, bytes: () => LIMIT });
    expect((await lesson(type))?.size).toBe(LIMIT);
    expect(written).toEqual([{ type: "image/webp", width: 2400, height: 1600, quality: 1 }]);
  });

  it("goes the usual way, at most 1,600 wide, when the exact copy is over 400 KB", async () => {
    browser({ ...screenshot, bytes: (_type, width) => (width > 1600 ? LIMIT + 1 : LIMIT * 2) });
    expect((await lesson("image/png"))?.type).toBe("image/webp");
    expect(written).toEqual([{ type: "image/webp", width: 2400, height: 1600, quality: 1 }, { type: "image/webp", width: 1600, height: 1067 }]);
  });

  it("never tries it for a JPEG", async () => {
    browser({ ...screenshot, bytes: () => 100 });
    await lesson("image/jpeg");
    expect(written).toEqual([{ type: "image/webp", width: 1600, height: 1067 }]);
  });

  it("keeps the PNG Safari writes instead, when that fits", async () => {
    browser({ ...screenshot, bytes: () => 100, writesWebp: false });
    expect((await lesson("image/png"))?.type).toBe("image/png");
    expect(written).toHaveLength(1);
  });

  it("goes on as for any picture in Safari when that PNG is too large", async () => {
    browser({ ...screenshot, bytes: (made) => (made === "image/png" ? LIMIT + 1 : 100), writesWebp: false });
    expect((await lesson("image/png"))?.type).toBe("image/jpeg");
    expect(written.map((one) => [one.type, one.width])).toEqual([["image/webp", 2400], ["image/webp", 1600], ["image/jpeg", 1600]]);
  });

  it.each([
    { width: 4000, height: 20_000, usual: [1600, 8000], exact: [1320, 6600] },
    { width: 20_000, height: 4000, usual: [1600, 320], exact: [2400, 480] },
  ])("keeps a canvas of a $width x $height picture within what iOS can draw", async ({ width, height, usual, exact }) => {
    browser({ width, height, bytes: (_type, canvasWidth) => (canvasWidth === exact[0] ? LIMIT + 1 : 100) });
    await lesson("image/png");
    expect(written.map((one) => [one.width, one.height])).toEqual([exact, usual]);
    for (const one of written) expect(one.width * one.height).toBeLessThan(16_000_000);
  });
});

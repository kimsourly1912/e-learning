// Pictures are made in the browser before they are sent, so a photo from a phone just works (decision 0063):
// `shrinkImage` makes a too large file smaller and leaves one that fits, and `redrawImage` always draws a new picture,
// for the picture editor. The server's own limit and checks stay as they are.

import { fitWithin, turnedSize } from "~/features/authoring/utils/crop";
import type { Rect, Size } from "~/features/authoring/utils/crop";

/** The longest side `shrinkImage` keeps: more than twice the lesson's text width, so it stays sharp on a dense screen. */
const MAX_SIDE = 2400;
const QUALITY = 0.85;
const SMALLER = 0.75;
const TRIES = 8;

/** Draws the picture turned by quarter turns, its left top corner at 0, 0 of the context. */
export function drawTurned(options: { context: CanvasRenderingContext2D; bitmap: ImageBitmap; turns: number }) {
  const { context, bitmap, turns } = options;
  const turn = turns % 4;
  context.save();
  if (turn === 1) context.translate(bitmap.height, 0);
  if (turn === 2) context.translate(bitmap.width, bitmap.height);
  if (turn === 3) context.translate(0, bitmap.width);
  context.rotate((turn * Math.PI) / 2);
  context.drawImage(bitmap, 0, 0);
  context.restore();
}

interface EncodeOptions {
  bitmap: ImageBitmap;
  turns: number;
  /** The part of the turned picture to keep. */
  rect: Rect;
  /** The size of the new picture. */
  size: Size;
  type: string;
}

function draw(options: Omit<EncodeOptions, "type">) {
  const { bitmap, turns, rect, size } = options;
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (context) {
    context.imageSmoothingQuality = "high";
    context.scale(size.width / rect.width, size.height / rect.height);
    context.translate(-rect.x, -rect.y);
    drawTurned({ context, bitmap, turns });
  }
  return canvas;
}

function encode(options: { canvas: HTMLCanvasElement; type: string }) {
  const { canvas, type } = options;
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

function hasSeeThrough(canvas: HTMLCanvasElement) {
  const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
  // Pixels that can't be read count as see-through: a JPEG would turn them black.
  if (!pixels) return true;
  for (let alpha = 3; alpha < pixels.length; alpha += 4) {
    if (pixels[alpha]! < 255) return true;
  }
  return false;
}

interface EncodeWithinOptions {
  bitmap: ImageBitmap;
  turns: number;
  rect: Rect;
  /** The size of the first try. */
  size: Size;
  name: string;
  maxBytes: number;
  /** Whether to write a JPEG where WebP can't be written. */
  asJpeg: (canvas: HTMLCanvasElement) => boolean;
}

/** A new WebP of the part, in at most `maxBytes`, smaller and smaller until it fits, or null when it can't be made. */
async function encodeWithin(options: EncodeWithinOptions): Promise<File | null> {
  const { bitmap, turns, rect, size, name, maxBytes, asJpeg } = options;
  let scale = 1;
  let type = "image/webp";
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const smaller = { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
    const canvas = draw({ bitmap, turns, rect, size: smaller });
    let blob = await encode({ canvas, type });
    // A browser that can't write WebP gives a PNG instead: a photo is far smaller as a JPEG.
    if (blob && blob.type !== type && asJpeg(canvas)) {
      type = "image/jpeg";
      blob = await encode({ canvas, type });
    }
    if (!blob) return null;
    if (blob.size <= maxBytes) return new File([blob], name, { type: blob.type });
    scale *= SMALLER;
  }
  return null;
}

/** The picture in at most `maxBytes` (the file itself when it already fits), or null when the browser can't read it. */
export async function shrinkImage(options: { file: File; maxBytes: number }): Promise<File | null> {
  const { file, maxBytes } = options;
  if (file.size <= maxBytes) return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const rect = { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
    const size = fitWithin({ size: rect, maxWidth: MAX_SIDE, maxHeight: MAX_SIDE });
    // Only a JPEG source is known to have no see-through parts.
    return await encodeWithin({ bitmap, turns: 0, rect, size, name: file.name, maxBytes, asJpeg: () => file.type === "image/jpeg" });
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

interface RedrawImageOptions {
  file: File;
  maxWidth: number;
  maxHeight: number;
  maxBytes: number;
  /** The file already decoded, upright. The caller closes it. */
  bitmap?: ImageBitmap;
  /** Quarter turns clockwise. */
  turns?: number;
  /** The part to keep, in pixels of the turned picture. The whole picture without it. */
  rect?: Rect;
}

/**
 * A new picture drawn from the file, never the file itself: what a photo carries besides its pixels, like the place it
 * was taken, is left behind. At most `maxWidth` by `maxHeight`, never enlarged; a moving picture becomes a still one.
 * A WebP, or where that can't be written a JPEG, or a PNG when it has see-through parts. Null when it can't be made.
 */
export async function redrawImage(options: RedrawImageOptions): Promise<File | null> {
  const { file, maxWidth, maxHeight, maxBytes, turns = 0 } = options;
  let opened: ImageBitmap | undefined;
  try {
    const bitmap = options.bitmap ?? (opened = await createImageBitmap(file));
    const full = turnedSize({ size: bitmap, turns });
    const rect = options.rect ?? { x: 0, y: 0, width: full.width, height: full.height };
    if (rect.x + rect.width > full.width || rect.y + rect.height > full.height) return null;
    const size = fitWithin({ size: rect, maxWidth, maxHeight });
    return await encodeWithin({ bitmap, turns, rect, size, name: file.name, maxBytes, asJpeg: (canvas) => file.type === "image/jpeg" || !hasSeeThrough(canvas) });
  } catch {
    return null;
  } finally {
    opened?.close();
  }
}

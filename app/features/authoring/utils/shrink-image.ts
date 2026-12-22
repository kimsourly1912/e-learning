// Pictures are made in the browser before they are sent, so a photo from a phone just works (decision 0063):
// `shrinkImage` makes a too large file smaller, and `cropImage` makes what the picture editor's frame shows. The
// server's own limit and checks stay as they are.

import { fitWithin, turnedSize } from "~/features/authoring/utils/crop";
import type { Rect, Size } from "~/features/authoring/utils/crop";

/** The longest side kept: more than twice the lesson's text width, so it stays sharp on a dense screen. */
export const MAX_SIDE = 2400;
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

function encode(options: EncodeOptions) {
  const { bitmap, turns, rect, size, type } = options;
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
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

interface EncodeWithinOptions {
  bitmap: ImageBitmap;
  turns: number;
  rect: Rect;
  file: File;
  maxBytes: number;
}

/** The part of the picture in at most `maxBytes`, smaller and smaller until it fits, or null when it can't be made. */
async function encodeWithin(options: EncodeWithinOptions): Promise<File | null> {
  const { bitmap, turns, rect, file, maxBytes } = options;
  const size = fitWithin({ size: rect, maxSide: MAX_SIDE });
  let scale = 1;
  let type = "image/webp";
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const smaller = { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
    let blob = await encode({ bitmap, turns, rect, size: smaller, type });
    // A browser that can't write WebP gives a PNG instead: a photo is far smaller as a JPEG, and it has no see-through parts.
    if (blob && blob.type !== type && file.type === "image/jpeg") {
      type = "image/jpeg";
      blob = await encode({ bitmap, turns, rect, size: smaller, type });
    }
    if (!blob) return null;
    if (blob.size <= maxBytes) return new File([blob], file.name, { type: blob.type });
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
    return await encodeWithin({ bitmap, turns: 0, rect, file, maxBytes });
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

interface CropImageOptions {
  /** The picture's file: its name and type are kept in mind. */
  file: File;
  /** The full picture, upright. The caller closes it. */
  bitmap: ImageBitmap;
  turns: number;
  /** The part to keep, in pixels of the turned full picture. */
  rect: Rect;
  maxBytes: number;
}

/**
 * The cropped part of the full picture. A PNG stays a PNG when it fits, so text in a screenshot stays exact; else it
 * becomes what `shrinkImage` would make of it. Null when the browser can't make it.
 */
export async function cropImage(options: CropImageOptions): Promise<File | null> {
  const { file, bitmap, turns, rect, maxBytes } = options;
  const full = turnedSize({ size: bitmap, turns });
  if (rect.x + rect.width > full.width || rect.y + rect.height > full.height) return null;
  try {
    if (file.type === "image/png") {
      const size = fitWithin({ size: rect, maxSide: MAX_SIDE });
      const blob = await encode({ bitmap, turns, rect, size, type: "image/png" });
      if (blob && blob.size <= maxBytes) return new File([blob], file.name, { type: blob.type });
    }
    return await encodeWithin({ bitmap, turns, rect, file, maxBytes });
  } catch {
    return null;
  }
}

// The maths of the picture editor. The frame stays still; the picture moves and zooms behind it and always fills it.
// A "place" is where the preview picture is drawn: its left top corner in the editor's box, and screen pixels per
// preview pixel. Turning by 90° is done by drawing the preview again, so a place never holds an angle.

export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Size {
  x: number;
  y: number;
}
export interface Place {
  left: number;
  top: number;
  scale: number;
}

/** How far in the zoom goes, as a multiple of the size that just fills the frame. */
export const MAX_ZOOM = 5;

/** A picture turned by `turns` quarter turns. */
export function turnedSize(options: { size: Size; turns: number }): Size {
  const { size, turns } = options;
  return turns % 2 === 0 ? { width: size.width, height: size.height } : { width: size.height, height: size.width };
}

/** The largest size of the same shape within the box. Never larger than the size given. */
export function fitWithin(options: { size: Size; maxWidth: number; maxHeight: number }): Size {
  const { size, maxWidth, maxHeight } = options;
  const scale = Math.min(1, maxWidth / size.width, maxHeight / size.height);
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}

/** The frame of the given shape (width / height) in the middle of the box, `margin` from the nearest edges. */
export function frameIn(options: { box: Size; ratio: number; margin: number }): Rect {
  const { box, ratio, margin } = options;
  const width = Math.max(1, Math.min(box.width - margin * 2, (box.height - margin * 2) * ratio));
  const height = width / ratio;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

/** The scale at which the picture just fills the frame: zoom 1. */
function fillScale(options: { frame: Rect; size: Size }) {
  const { frame, size } = options;
  return Math.max(frame.width / size.width, frame.height / size.height);
}

export function zoomOf(options: { place: Place; frame: Rect; size: Size }) {
  const { place, frame, size } = options;
  return place.scale / fillScale({ frame, size });
}

function clamp(options: { value: number; min: number; max: number }) {
  const { value, min, max } = options;
  return Math.min(max, Math.max(min, value));
}

/** The picture filling the frame, centred: the start, and Reset. */
export function centredPlace(options: { frame: Rect; size: Size }): Place {
  const { frame, size } = options;
  const scale = fillScale({ frame, size });
  return {
    left: frame.x + (frame.width - size.width * scale) / 2,
    top: frame.y + (frame.height - size.height * scale) / 2,
    scale,
  };
}

/**
 * The nearest place to `next` that keeps the zoom in range and the frame covered. A zoom past the limit stops at the
 * limit around the same point (position is linear in the scale), so the picture doesn't slide.
 */
export function holdPlace(options: { next: Place; previous: Place; frame: Rect; size: Size }): Place {
  const { next, previous, frame, size } = options;
  const min = fillScale({ frame, size });
  const scale = clamp({ value: next.scale, min, max: min * MAX_ZOOM });
  let { left, top } = next;
  if (scale !== next.scale && next.scale !== previous.scale) {
    const part = (scale - previous.scale) / (next.scale - previous.scale);
    left = previous.left + (next.left - previous.left) * part;
    top = previous.top + (next.top - previous.top) * part;
  }
  return {
    left: clamp({ value: left, min: frame.x + frame.width - size.width * scale, max: frame.x }),
    top: clamp({ value: top, min: frame.y + frame.height - size.height * scale, max: frame.y }),
    scale,
  };
}

/** Zooms to `zoom` around the middle of the frame. */
export function zoomPlace(options: { place: Place; zoom: number; frame: Rect; size: Size }): Place {
  const { place, zoom, frame, size } = options;
  const scale = fillScale({ frame, size }) * zoom;
  const part = scale / place.scale;
  const centreX = frame.x + frame.width / 2;
  const centreY = frame.y + frame.height / 2;
  const next = { left: centreX - (centreX - place.left) * part, top: centreY - (centreY - place.top) * part, scale };
  return holdPlace({ next, previous: place, frame, size });
}

/** The same part of the picture in a frame of another size (the window changed, or the phone turned). */
export function reframePlace(options: { place: Place; from: Rect; to: Rect }): Place {
  const { place, from, to } = options;
  const part = to.width / from.width;
  return { left: to.x + (place.left - from.x) * part, top: to.y + (place.top - from.y) * part, scale: place.scale * part };
}

// The preview is drawn scaled around its own middle (a CSS transform), so a CSS matrix is not the left top corner.

export function placeFromMatrix(options: { matrix: readonly number[]; size: Size }): Place {
  const { matrix, size } = options;
  const [scale = 1, , , , x = 0, y = 0] = matrix;
  return { left: size.width / 2 + x - (size.width * scale) / 2, top: size.height / 2 + y - (size.height * scale) / 2, scale };
}

export function matrixFromPlace(options: { place: Place; size: Size }) {
  const { place, size } = options;
  const x = place.left - size.width / 2 + (size.width * place.scale) / 2;
  const y = place.top - size.height / 2 + (size.height * place.scale) / 2;
  return [place.scale, 0, 0, place.scale, x, y] as [number, number, number, number, number, number];
}

interface CropRectOptions {
  /** The full picture, before turning. */
  picture: Size;
  turns: number;
  /** The preview, after turning: the full turned picture made smaller. */
  preview: Size;
  place: Place;
  frame: Rect;
}

/** What the frame shows, in whole pixels of the turned full picture, never outside it. */
export function cropRect(options: CropRectOptions): Rect {
  const { picture, turns, preview, place, frame } = options;
  const full = turnedSize({ size: picture, turns });
  // Screen pixels to full-picture pixels.
  const toFull = full.width / (preview.width * place.scale);
  const ratio = frame.width / frame.height;
  let width = clamp({ value: Math.round(frame.width * toFull), min: 1, max: full.width });
  let height = Math.max(1, Math.round(width / ratio));
  if (height > full.height) {
    height = full.height;
    width = clamp({ value: Math.round(height * ratio), min: 1, max: full.width });
  }
  return {
    x: clamp({ value: Math.round((frame.x - place.left) * toFull), min: 0, max: full.width - width }),
    y: clamp({ value: Math.round((frame.y - place.top) * toFull), min: 0, max: full.height - height }),
    width,
    height,
  };
}

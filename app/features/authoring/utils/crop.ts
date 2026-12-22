// The maths of the picture editor, in two ways of working. A cover: the frame has one shape and stays still, the picture
// moves and zooms behind it and always fills it. A lesson picture: the frame is free, moved and resized inside what of
// the picture shows, and the picture moves behind it. A "place" is where the preview picture is drawn: its left top corner in the editor's box, and screen pixels per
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

/** The scale that counts as zoom 1, and the scales the zoom may go between. */
export interface ZoomLimits {
  one: number;
  min: number;
  max: number;
}

/** A still frame: zoom 1 just fills it, and the picture never gets smaller. */
function fillLimits(options: { frame: Rect; size: Size }): ZoomLimits {
  const { frame, size } = options;
  const one = Math.max(frame.width / size.width, frame.height / size.height);
  return { one, min: one, max: one * MAX_ZOOM };
}

export function zoomOf(options: { place: Place; frame: Rect; size: Size; limits?: ZoomLimits }) {
  const { place, frame, size, limits = fillLimits({ frame, size }) } = options;
  return place.scale / limits.one;
}

function clamp(options: { value: number; min: number; max: number }) {
  const { value, min, max } = options;
  return Math.min(max, Math.max(min, value));
}

/** The picture filling the frame, centred: the start, and Reset. */
export function centredPlace(options: { frame: Rect; size: Size }): Place {
  const { frame, size } = options;
  const scale = fillLimits({ frame, size }).one;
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
export function holdPlace(options: { next: Place; previous: Place; frame: Rect; size: Size; limits?: ZoomLimits }): Place {
  const { next, previous, frame, size, limits = fillLimits({ frame, size }) } = options;
  const scale = clamp({ value: next.scale, min: limits.min, max: Math.max(limits.min, limits.max) });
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
export function zoomPlace(options: { place: Place; zoom: number; frame: Rect; size: Size; limits?: ZoomLimits }): Place {
  const { place, zoom, frame, size, limits = fillLimits({ frame, size }) } = options;
  const scale = limits.one * zoom;
  const part = scale / place.scale;
  const centreX = frame.x + frame.width / 2;
  const centreY = frame.y + frame.height / 2;
  const next = { left: centreX - (centreX - place.left) * part, top: centreY - (centreY - place.top) * part, scale };
  return holdPlace({ next, previous: place, frame, size, limits });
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

// ---- The free frame. Everything is in screen pixels of the editor's box.

/** The smallest a side of the free frame gets, so its handles stay usable. */
export const MIN_FRAME_SIDE = 40;

export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** The part of the box the frame may be in: `margin` from its edges, so the handles stay reachable. */
function innerBox(options: { box: Size; margin: number }): Rect {
  const { box, margin } = options;
  return { x: margin, y: margin, width: Math.max(1, box.width - margin * 2), height: Math.max(1, box.height - margin * 2) };
}

/** The scale at which the whole picture just shows in the box. */
function containScale(options: { box: Size; margin: number; size: Size }) {
  const { box, margin, size } = options;
  const inner = innerBox({ box, margin });
  return Math.min(inner.width / size.width, inner.height / size.height);
}

export function pictureRect(options: { place: Place; size: Size }): Rect {
  const { place, size } = options;
  return { x: place.left, y: place.top, width: size.width * place.scale, height: size.height * place.scale };
}

/** The whole picture in the middle of the box: the start, and Reset. */
export function wholePlace(options: { box: Size; margin: number; size: Size }): Place {
  const { box, margin, size } = options;
  const scale = containScale({ box, margin, size });
  return { left: (box.width - size.width * scale) / 2, top: (box.height - size.height * scale) / 2, scale };
}

/** Zoom 1 is the whole picture in the box. Zooming out also stops before the picture gets smaller than the frame. */
export function freeLimits(options: { box: Size; margin: number; size: Size; frame: Rect }): ZoomLimits {
  const { box, margin, size, frame } = options;
  const one = containScale({ box, margin, size });
  return { one, min: Math.max(one, frame.width / size.width, frame.height / size.height), max: one * MAX_ZOOM };
}

/** Where the frame may be: on the picture, and on screen. */
export function frameBounds(options: { box: Size; margin: number; size: Size; place: Place }): Rect {
  const { box, margin, size, place } = options;
  const inner = innerBox({ box, margin });
  const picture = pictureRect({ place, size });
  const x = Math.max(inner.x, picture.x);
  const y = Math.max(inner.y, picture.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(inner.x + inner.width, picture.x + picture.width) - x),
    height: Math.max(0, Math.min(inner.y + inner.height, picture.y + picture.height) - y),
  };
}

/** The largest frame of the shape (width / height) in the middle of the bounds. */
export function shapeFrame(options: { bounds: Rect; ratio: number }): Rect {
  const { bounds, ratio } = options;
  const width = Math.min(bounds.width, bounds.height * ratio);
  const height = width / ratio;
  return { x: bounds.x + (bounds.width - width) / 2, y: bounds.y + (bounds.height - height) / 2, width, height };
}

/** The frame moved, stopped at the bounds. */
export function moveFrame(options: { frame: Rect; dx: number; dy: number; bounds: Rect }): Rect {
  const { frame, dx, dy, bounds } = options;
  return {
    x: clamp({ value: frame.x + dx, min: bounds.x, max: bounds.x + bounds.width - frame.width }),
    y: clamp({ value: frame.y + dy, min: bounds.y, max: bounds.y + bounds.height - frame.height }),
    width: frame.width,
    height: frame.height,
  };
}

interface AxisOptions {
  /** The frame's left or top edge, and its width or height. */
  start: number;
  length: number;
  /** -1: the left or top edge is dragged; 1: the right or bottom one; 0: neither. */
  side: number;
  /** Where the dragged edge is wanted. */
  to: number;
  from: number;
  room: number;
}

/** One side of a free frame: the dragged edge follows, the other one stays. */
function dragAxis(options: AxisOptions) {
  const { start, length, side, to, from, room } = options;
  if (side === 0) return { start, length };
  const fixed = side > 0 ? start : start + length;
  const most = side > 0 ? from + room - fixed : fixed - from;
  const size = clamp({ value: (to - fixed) * side, min: Math.min(MIN_FRAME_SIDE, most), max: most });
  return { start: side > 0 ? fixed : fixed - size, length: size };
}

interface ResizeFrameOptions {
  /** The frame as it was when the drag began. */
  start: Rect;
  handle: Handle;
  /** Where the dragged edges are wanted. */
  x: number;
  y: number;
  bounds: Rect;
  /** Keep this shape (width / height). */
  ratio?: number;
}

/**
 * The frame with a handle dragged: never outside the bounds, never under the smallest side (unless the bounds are), and
 * of the same shape when one is kept. The opposite edge or corner stays; with a shape, the side handles grow the other
 * way around the frame's middle, moved back inside when they would leave the bounds.
 */
export function resizeFrame(options: ResizeFrameOptions): Rect {
  const { start, handle, x, y, bounds, ratio } = options;
  const across = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const down = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
  if (!ratio) {
    const wide = dragAxis({ start: start.x, length: start.width, side: across, to: x, from: bounds.x, room: bounds.width });
    const tall = dragAxis({ start: start.y, length: start.height, side: down, to: y, from: bounds.y, room: bounds.height });
    return { x: wide.start, y: tall.start, width: wide.length, height: tall.length };
  }
  const left = across > 0 ? start.x : start.x + start.width;
  const top = down > 0 ? start.y : start.y + start.height;
  const roomX = across === 0 ? bounds.width : across > 0 ? bounds.x + bounds.width - left : left - bounds.x;
  const roomY = down === 0 ? bounds.height : down > 0 ? bounds.y + bounds.height - top : top - bounds.y;
  const most = Math.min(roomX, roomY * ratio);
  const wanted = Math.max(across === 0 ? 0 : (x - left) * across, down === 0 ? 0 : (y - top) * down * ratio);
  const width = clamp({ value: wanted, min: Math.min(MIN_FRAME_SIDE * Math.max(1, ratio), most), max: most });
  const height = width / ratio;
  const centred = (from: { middle: number; length: number; min: number; room: number }) =>
    clamp({ value: from.middle - from.length / 2, min: from.min, max: from.min + from.room - from.length });
  return {
    x: across === 0 ? centred({ middle: start.x + start.width / 2, length: width, min: bounds.x, room: bounds.width }) : across > 0 ? left : left - width,
    y: down === 0 ? centred({ middle: start.y + start.height / 2, length: height, min: bounds.y, room: bounds.height }) : down > 0 ? top : top - height,
    width,
    height,
  };
}

/** Where a dragged edge is, read from the box Cropper proposes: the one that isn't the edge that stays. */
function draggedEdge(options: { from: number; length: number; fixed: number }) {
  const { from, length, fixed } = options;
  return Math.abs(from - fixed) < 0.5 ? from + length : from;
}

/** A handle drag as Cropper reports it (it has no limits of its own), held to ours. */
export function heldResize(options: { start: Rect; proposed: Rect; handle: Handle; bounds: Rect; ratio?: number }): Rect {
  const { start, proposed, handle, bounds, ratio } = options;
  const x = draggedEdge({ from: proposed.x, length: proposed.width, fixed: handle.includes("w") ? start.x + start.width : start.x });
  const y = draggedEdge({ from: proposed.y, length: proposed.height, fixed: handle.includes("n") ? start.y + start.height : start.y });
  return resizeFrame({ start, handle, x, y, bounds, ratio });
}

/** Shift with an arrow: the frame grows or shrinks by its bottom right corner. */
export function stepResize(options: { frame: Rect; dx: number; dy: number; bounds: Rect; ratio?: number }): Rect {
  const { frame, dx, dy, bounds, ratio } = options;
  let x = frame.x + frame.width + dx;
  let y = frame.y + frame.height + dy;
  if (ratio) {
    const width = frame.width + (dx || dy * ratio);
    x = frame.x + width;
    y = frame.y + width / ratio;
  }
  return resizeFrame({ start: frame, handle: "se", x, y, bounds, ratio });
}

/** The box changed size: the same part of the picture stays in the frame, smaller if the new box needs it. */
export function reframeFree(options: { place: Place; frame: Rect; size: Size; zoom: number; box: Size; margin: number }) {
  const { place, frame, size, zoom, box, margin } = options;
  const part = { x: (frame.x - place.left) / place.scale, y: (frame.y - place.top) / place.scale, width: frame.width / place.scale, height: frame.height / place.scale };
  const inner = innerBox({ box, margin });
  const scale = Math.min(containScale({ box, margin, size }) * zoom, inner.width / part.width, inner.height / part.height);
  const next = { left: box.width / 2 - (part.x + part.width / 2) * scale, top: box.height / 2 - (part.y + part.height / 2) * scale, scale };
  return {
    place: next,
    frame: { x: next.left + part.x * scale, y: next.top + part.y * scale, width: part.width * scale, height: part.height * scale },
  };
}

/**
 * What a free frame shows, in whole pixels of the turned full picture, never outside it. Each side is measured on its
 * own, so a frame around the whole picture gives every pixel of it, however the preview's sides were rounded.
 */
export function freeCropRect(options: CropRectOptions): Rect {
  const { picture, turns, preview, place, frame } = options;
  const full = turnedSize({ size: picture, turns });
  const across = full.width / (preview.width * place.scale);
  const down = full.height / (preview.height * place.scale);
  const x = clamp({ value: Math.round((frame.x - place.left) * across), min: 0, max: full.width - 1 });
  const y = clamp({ value: Math.round((frame.y - place.top) * down), min: 0, max: full.height - 1 });
  return {
    x,
    y,
    width: clamp({ value: Math.round(frame.width * across), min: 1, max: full.width - x }),
    height: clamp({ value: Math.round(frame.height * down), min: 1, max: full.height - y }),
  };
}

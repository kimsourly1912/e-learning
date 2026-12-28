// The arithmetic of the diagram viewer: how big a drawing is shown and where. A view is the drawing's scale (1 is the
// size it was drawn at) and the place of its top left corner in the box, in px.

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface View extends Point {
  scale: number;
}

export interface Frame {
  /** The box the drawing is seen through. */
  box: Size;
  /** The drawing at scale 1. */
  drawing: Size;
}

/** Room kept around the drawing, in px. */
const MARGIN = 24;
/** How much of the drawing stays in the box when it is dragged to an edge, in px. */
const KEEP = 80;
const MAX_SCALE = 4;
/** "Fit" doesn't blow a small drawing up past this. */
const MAX_FIT = 2;
/** Under this the text of a drawing is too small to read. */
const READABLE = 0.7;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

export function fitScale(frame: Frame) {
  const { box, drawing } = frame;
  return Math.min((box.width - 2 * MARGIN) / drawing.width, (box.height - 2 * MARGIN) / drawing.height, MAX_FIT);
}

/** Along one side: the drawing goes where it is dragged, until only a strip of it is left in the box. */
function place(options: { offset: number; box: number; size: number }) {
  const { offset, box, size } = options;
  const kept = Math.min(KEEP, size);
  return clamp(offset, kept - size, box - kept);
}

/** The nearest allowed view: the drawing is never lost outside the box. */
export function settle(options: { frame: Frame; view: View }): View {
  const { frame, view } = options;
  const { box, drawing } = frame;
  return {
    scale: view.scale,
    x: place({ offset: view.x, box: box.width, size: drawing.width * view.scale }),
    y: place({ offset: view.y, box: box.height, size: drawing.height * view.scale }),
  };
}

/** In the middle of the box; along a side where it doesn't fit, from its start. */
function centred(options: { frame: Frame; scale: number }): View {
  const { frame, scale } = options;
  const { box, drawing } = frame;
  return {
    scale,
    x: Math.max((box.width - drawing.width * scale) / 2, MARGIN),
    y: Math.max((box.height - drawing.height * scale) / 2, MARGIN),
  };
}

/** The whole drawing in the box. */
export function fitView(frame: Frame): View {
  return centred({ frame, scale: fitScale(frame) });
}

/** The view a drawing opens with: all of it, unless its text would be too small. Then its top, at a readable size. */
export function firstView(frame: Frame): View {
  const fit = fitScale(frame);
  const scale = fit >= READABLE ? fit : clamp((frame.box.width - 2 * MARGIN) / frame.drawing.width, READABLE, 1);
  return centred({ frame, scale });
}

/** Zooms by a factor and keeps the given point of the box over the same spot of the drawing. */
export function zoomAt(options: { frame: Frame; view: View; factor: number; at: Point }): View {
  const { frame, view, factor, at } = options;
  const scale = clamp(view.scale * factor, Math.min(fitScale(frame), 1), MAX_SCALE);
  const ratio = scale / view.scale;
  return settle({ frame, view: { scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio } });
}

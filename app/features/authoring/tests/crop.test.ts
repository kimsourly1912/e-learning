import { describe, expect, it } from "vitest";
import {
  MAX_ZOOM,
  MIN_FRAME_SIDE,
  centredPlace,
  cropRect,
  fitWithin,
  frameBounds,
  frameIn,
  freeCropRect,
  freeLimits,
  heldResize,
  holdPlace,
  matrixFromPlace,
  moveFrame,
  pictureRect,
  placeFromMatrix,
  reframeFree,
  reframePlace,
  resizeFrame,
  shapeFrame,
  stepResize,
  wholePlace,
  zoomOf,
  zoomPlace,
} from "~/features/authoring/utils/crop";
import type { Handle, Place, Rect, Size } from "~/features/authoring/utils/crop";

// The frame is 320 × 180 at (16, 36). The full picture is 3200 × 2400; its preview is half as large.

const frame = { x: 16, y: 36, width: 320, height: 180 };
const picture = { width: 3200, height: 2400 };
const preview = { width: 1600, height: 1200 };

function rectOf(options: { place: Place; turns?: number; full?: Size; small?: Size }) {
  const { place, turns = 0, full = picture, small = preview } = options;
  return cropRect({ picture: full, turns, preview: small, place, frame });
}

function expectInside(options: { rect: ReturnType<typeof cropRect>; full: Size }) {
  const { rect, full } = options;
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(full.width);
  expect(rect.y + rect.height).toBeLessThanOrEqual(full.height);
  for (const value of Object.values(rect)) expect(Number.isInteger(value)).toBe(true);
}

describe("cropRect", () => {
  it("takes the widest 16:9 from the middle of a picture at the start", () => {
    expect(rectOf({ place: centredPlace({ frame, size: preview }) })).toEqual({ x: 0, y: 300, width: 3200, height: 1800 });
  });

  it("follows the picture when it moves", () => {
    const start = centredPlace({ frame, size: preview });
    // The picture moves 16 screen pixels down: 160 pixels of the full picture higher up show.
    const moved = holdPlace({ next: { ...start, top: start.top + 16 }, previous: start, frame, size: preview });
    expect(rectOf({ place: moved })).toEqual({ x: 0, y: 140, width: 3200, height: 1800 });
  });

  it("takes a smaller part from the middle when zoomed in", () => {
    const start = centredPlace({ frame, size: preview });
    const zoomed = zoomPlace({ place: start, zoom: 2, frame, size: preview });
    expect(rectOf({ place: zoomed })).toEqual({ x: 800, y: 750, width: 1600, height: 900 });
  });

  it.each([
    { turns: 0, expected: { x: 0, y: 300, width: 3200, height: 1800 } },
    { turns: 1, expected: { x: 0, y: 925, width: 2400, height: 1350 } },
    { turns: 2, expected: { x: 0, y: 300, width: 3200, height: 1800 } },
    { turns: 3, expected: { x: 0, y: 925, width: 2400, height: 1350 } },
  ])("measures the turned picture after $turns quarter turns", ({ turns, expected }) => {
    const small = turns % 2 ? { width: 1200, height: 1600 } : preview;
    expect(rectOf({ place: centredPlace({ frame, size: small }), turns, small })).toEqual(expected);
  });

  it("crops a portrait photo across its width", () => {
    const full = { width: 3024, height: 4032 };
    const small = fitWithin({ size: full, maxWidth: 1600, maxHeight: 1600 });
    const rect = rectOf({ place: centredPlace({ frame, size: small }), full, small });
    expect(rect).toEqual({ x: 0, y: 1166, width: 3024, height: 1701 });
  });

  it("never reaches outside the picture, whatever the rounding", () => {
    for (const full of [{ width: 1919, height: 1081 }, { width: 333, height: 1999 }, { width: 2001, height: 3 }, { width: 1, height: 1 }]) {
      for (const turns of [0, 1]) {
        const turned = turns ? { width: full.height, height: full.width } : full;
        const small = fitWithin({ size: turned, maxWidth: 1600, maxHeight: 1600 });
        const start = centredPlace({ frame, size: small });
        for (const zoom of [1, 1.0001, 2.37, MAX_ZOOM]) {
          const zoomed = zoomPlace({ place: start, zoom, frame, size: small });
          for (const push of [-10_000, 0, 10_000]) {
            const next = { ...zoomed, left: zoomed.left + push, top: zoomed.top + push };
            const place = holdPlace({ next, previous: zoomed, frame, size: small });
            expectInside({ rect: rectOf({ place, turns, full, small }), full: turned });
          }
        }
      }
    }
  });
});

describe("holdPlace", () => {
  const start = centredPlace({ frame, size: preview });

  it("keeps the frame covered", () => {
    const held = holdPlace({ next: { ...start, left: 500, top: -5000 }, previous: start, frame, size: preview });
    expect(held.left).toBe(frame.x);
    expect(held.top).toBeCloseTo(frame.y + frame.height - preview.height * held.scale);
  });

  it("stops the zoom between filling the frame and the limit", () => {
    const out = holdPlace({ next: { ...start, scale: start.scale / 3 }, previous: start, frame, size: preview });
    expect(zoomOf({ place: out, frame, size: preview })).toBeCloseTo(1);
    expect(zoomOf({ place: zoomPlace({ place: start, zoom: 99, frame, size: preview }), frame, size: preview })).toBeCloseTo(MAX_ZOOM);
  });

  it("stops a zoom around a point at the limit without sliding", () => {
    // Zoom to 10 times around the frame's left top corner: the picture point there must stay there at the limit.
    const point = { x: frame.x, y: frame.y };
    const factor = 10;
    const next = { left: point.x - (point.x - start.left) * factor, top: point.y - (point.y - start.top) * factor, scale: start.scale * factor };
    const held = holdPlace({ next, previous: start, frame, size: preview });
    expect((point.x - held.left) / held.scale).toBeCloseTo((point.x - start.left) / start.scale);
    expect((point.y - held.top) / held.scale).toBeCloseTo((point.y - start.top) / start.scale);
  });
});

describe("the editor's other sums", () => {
  it("puts the widest frame of the shape in the middle of the box", () => {
    expect(frameIn({ box: { width: 352, height: 384 }, ratio: 16 / 9, margin: 16 })).toEqual({ x: 16, y: 102, width: 320, height: 180 });
  });

  it("shows the same part in a frame of another size", () => {
    const zoomed = zoomPlace({ place: centredPlace({ frame, size: preview }), zoom: 2, frame, size: preview });
    const to = { x: 0, y: 0, width: 640, height: 360 };
    const place = reframePlace({ place: zoomed, from: frame, to });
    expect(cropRect({ picture, turns: 0, preview, place, frame: to })).toEqual(rectOf({ place: zoomed }));
  });

  it("turns a place into Cropper's matrix and back", () => {
    const place = { left: -40, top: 12, scale: 0.25 };
    const back = placeFromMatrix({ matrix: matrixFromPlace({ place, size: preview }), size: preview });
    expect(back.left).toBeCloseTo(place.left);
    expect(back.top).toBeCloseTo(place.top);
    expect(back.scale).toBe(place.scale);
  });
});

describe("the free frame", () => {
  // A 432 × 332 box with a 16 margin holds a 4:3 picture at 400 × 300.
  const box = { width: 432, height: 332 };
  const margin = 16;
  const size = { width: 1600, height: 1200 };
  const whole = wholePlace({ box, margin, size });
  const bounds = frameBounds({ box, margin, size, place: whole });
  const HANDLES: Handle[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
  const middle: Rect = { x: 116, y: 116, width: 200, height: 100 };

  function inside(options: { frame: Rect; within: Rect }) {
    const { frame, within } = options;
    expect(frame.x).toBeGreaterThanOrEqual(within.x - 1e-9);
    expect(frame.y).toBeGreaterThanOrEqual(within.y - 1e-9);
    expect(frame.x + frame.width).toBeLessThanOrEqual(within.x + within.width + 1e-9);
    expect(frame.y + frame.height).toBeLessThanOrEqual(within.y + within.height + 1e-9);
  }

  it("starts around the whole picture, and that keeps every pixel, however the preview was rounded", () => {
    expect(pictureRect({ place: whole, size })).toEqual({ x: 16, y: 16, width: 400, height: 300 });
    for (const full of [{ width: 4031, height: 3023 }, { width: 1999, height: 333 }, { width: 3, height: 4000 }, { width: 1, height: 1 }]) {
      for (const turns of [0, 1]) {
        const turned = turns ? { width: full.height, height: full.width } : full;
        const small = fitWithin({ size: turned, maxWidth: 1600, maxHeight: 1600 });
        const place = wholePlace({ box, margin, size: small });
        const frame = pictureRect({ place, size: small });
        expect(freeCropRect({ picture: full, turns, preview: small, place, frame })).toEqual({ x: 0, y: 0, ...turned });
      }
    }
  });

  it("moves up to every edge and no further", () => {
    expect(moveFrame({ frame: middle, dx: -999, dy: -999, bounds })).toMatchObject({ x: 16, y: 16 });
    expect(moveFrame({ frame: middle, dx: 999, dy: 999, bounds })).toMatchObject({ x: 216, y: 216, width: 200, height: 100 });
  });

  it.each([
    { handle: "e" as Handle, x: 999, y: 0, expected: { x: 116, y: 116, width: 300, height: 100 } },
    { handle: "w" as Handle, x: -999, y: 0, expected: { x: 16, y: 116, width: 300, height: 100 } },
    { handle: "s" as Handle, x: 0, y: 999, expected: { x: 116, y: 116, width: 200, height: 200 } },
    { handle: "n" as Handle, x: 0, y: -999, expected: { x: 116, y: 16, width: 200, height: 200 } },
    { handle: "nw" as Handle, x: -999, y: -999, expected: { x: 16, y: 16, width: 300, height: 200 } },
    { handle: "se" as Handle, x: 999, y: 999, expected: { x: 116, y: 116, width: 300, height: 200 } },
  ])("resizes to the edge of the picture with the $handle handle", ({ handle, x, y, expected }) => {
    expect(resizeFrame({ start: middle, handle, x, y, bounds })).toEqual(expected);
  });

  it("never gets under the smallest side, also when the handle is dragged past the other side", () => {
    for (const handle of HANDLES) {
      for (const [x, y] of [[-999, -999], [999, 999], [216, 166]] as const) {
        const frame = resizeFrame({ start: middle, handle, x, y, bounds });
        inside({ frame, within: bounds });
        expect(Math.min(frame.width, frame.height)).toBeGreaterThanOrEqual(MIN_FRAME_SIDE);
      }
    }
  });

  it.each([
    { name: "wide", full: { width: 1600, height: 400 } },
    { name: "tall", full: { width: 400, height: 1600 } },
  ])("puts the largest centred frame of each shape on a $name picture, and the handles keep it", ({ full }) => {
    const place = wholePlace({ box, margin, size: full });
    const within = frameBounds({ box, margin, size: full, place });
    for (const ratio of [16 / 9, 4 / 3, 1]) {
      const shaped = shapeFrame({ bounds: within, ratio });
      inside({ frame: shaped, within });
      expect(shaped.width / shaped.height).toBeCloseTo(ratio);
      // One side fills the picture, and it sits in the middle.
      expect(Math.max(shaped.width / within.width, shaped.height / within.height)).toBeCloseTo(1);
      expect(shaped.x + shaped.width / 2).toBeCloseTo(within.x + within.width / 2);
      expect(shaped.y + shaped.height / 2).toBeCloseTo(within.y + within.height / 2);
      for (const handle of HANDLES) {
        for (const [x, y] of [[-999, -999], [999, 999], [216, 166], [-999, 999], [999, -999]] as const) {
          const frame = resizeFrame({ start: shaped, handle, x, y, bounds: within, ratio });
          inside({ frame, within });
          expect(frame.width / frame.height).toBeCloseTo(ratio);
          expect(Math.min(frame.width, frame.height)).toBeGreaterThanOrEqual(Math.min(MIN_FRAME_SIDE, within.width / ratio, within.height) - 1e-9);
        }
      }
    }
  });

  it("reads which edge Cropper dragged, also past the opposite one", () => {
    expect(heldResize({ start: middle, proposed: { ...middle, width: 250 }, handle: "e", bounds })).toEqual({ ...middle, width: 250 });
    // Cropper turns the box over: its left edge is then the pointer.
    expect(heldResize({ start: middle, proposed: { ...middle, x: 40, width: 76 }, handle: "e", bounds })).toEqual({ ...middle, width: MIN_FRAME_SIDE });
    expect(heldResize({ start: middle, proposed: { x: 66, y: 116, width: 250, height: 100 }, handle: "w", bounds })).toEqual({ x: 66, y: 116, width: 250, height: 100 });
  });

  it("grows and shrinks by its bottom right corner with the keys, keeping a shape", () => {
    expect(stepResize({ frame: middle, dx: 10, dy: 0, bounds })).toEqual({ ...middle, width: 210 });
    expect(stepResize({ frame: middle, dx: 0, dy: -10, bounds })).toEqual({ ...middle, height: 90 });
    expect(stepResize({ frame: middle, dx: -10, dy: 0, bounds, ratio: 2 })).toEqual({ ...middle, width: 190, height: 95 });
    expect(stepResize({ frame: middle, dx: 0, dy: 10, bounds, ratio: 2 })).toEqual({ ...middle, width: 220, height: 110 });
  });

  it("zooms from the whole picture, and stops zooming out before the picture leaves the frame", () => {
    const limits = freeLimits({ box, margin, size, frame: middle });
    expect(limits).toEqual({ one: 0.25, min: 0.25, max: 0.25 * MAX_ZOOM });
    const zoomed = zoomPlace({ place: whole, zoom: 2, frame: middle, size, limits });
    expect(zoomOf({ place: zoomed, frame: middle, size, limits })).toBeCloseTo(2);
    // A frame wider than the whole picture at zoom 1: the zoom stops where the picture is as wide as the frame.
    const wide = { x: -4, y: 116, width: 440, height: 100 };
    const held = holdPlace({ next: whole, previous: zoomed, frame: wide, size, limits: freeLimits({ box, margin, size, frame: wide }) });
    expect(held.scale).toBeCloseTo(440 / 1600);
    inside({ frame: wide, within: pictureRect({ place: held, size }) });
  });

  it("keeps the frame on the picture when the picture moves behind it", () => {
    const limits = freeLimits({ box, margin, size, frame: middle });
    const zoomed = zoomPlace({ place: whole, zoom: 2, frame: middle, size, limits });
    for (const push of [-10_000, 10_000]) {
      const place = holdPlace({ next: { ...zoomed, left: push, top: push }, previous: zoomed, frame: middle, size, limits });
      inside({ frame: middle, within: pictureRect({ place, size }) });
    }
  });

  it("shows the same part of the picture in a box of another size", () => {
    const limits = freeLimits({ box, margin, size, frame: middle });
    const place = zoomPlace({ place: whole, zoom: 2, frame: middle, size, limits });
    const before = freeCropRect({ picture: size, turns: 0, preview: size, place, frame: middle });
    for (const next of [{ width: 232, height: 332 }, { width: 900, height: 600 }]) {
      const moved = reframeFree({ place, frame: middle, size, zoom: 2, box: next, margin });
      expect(freeCropRect({ picture: size, turns: 0, preview: size, place: moved.place, frame: moved.frame })).toEqual(before);
      inside({ frame: moved.frame, within: frameBounds({ box: next, margin, size, place: moved.place }) });
    }
  });

  it("turns with the picture: a quarter turn swaps its sides", () => {
    const small = { width: 1200, height: 1600 };
    const place = wholePlace({ box, margin, size: small });
    expect(freeCropRect({ picture: size, turns: 1, preview: small, place, frame: pictureRect({ place, size: small }) })).toEqual({ x: 0, y: 0, width: 1200, height: 1600 });
  });
});

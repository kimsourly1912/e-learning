import { describe, expect, it } from "vitest";
import {
  MAX_ZOOM,
  centredPlace,
  cropRect,
  fitWithin,
  frameIn,
  holdPlace,
  matrixFromPlace,
  placeFromMatrix,
  reframePlace,
  zoomOf,
  zoomPlace,
} from "~/features/authoring/utils/crop";
import type { Place, Size } from "~/features/authoring/utils/crop";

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

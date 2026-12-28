import { describe, expect, it } from "vitest";
import { firstView, fitView, settle, zoomAt } from "~/features/documents/utils/pan-zoom";

const box = { width: 1048, height: 648 };

describe("the diagram viewer's view", () => {
  it("fits and centres a drawing, and doesn't blow a small one up", () => {
    expect(fitView({ box, drawing: { width: 2000, height: 600 } })).toEqual({ scale: 0.5, x: 24, y: 174 });
    expect(fitView({ box, drawing: { width: 100, height: 50 } }).scale).toBe(2);
  });

  it("opens a long drawing at its top and a readable size, not shrunk to fit", () => {
    const frame = { box, drawing: { width: 800, height: 3000 } };
    expect(fitView(frame).scale).toBe(0.2);
    expect(firstView(frame)).toEqual({ scale: 1, x: 124, y: 24 });
    // A phone: wider than the screen, from its left edge.
    expect(firstView({ box: { width: 390, height: 700 }, drawing: { width: 1000, height: 3000 } })).toEqual({ scale: 0.7, x: 24, y: 24 });
  });

  it("zooms around the pointer, within limits", () => {
    const frame = { box, drawing: { width: 2000, height: 2000 } };
    const view = { scale: 1, x: -400, y: -300 };
    const at = { x: 200, y: 100 };
    const closer = zoomAt({ frame, view, factor: 2, at });
    expect(closer).toEqual({ scale: 2, x: -1000, y: -700 });
    expect(zoomAt({ frame, view, factor: 100, at }).scale).toBe(4);
    expect(zoomAt({ frame, view, factor: 0.001, at }).scale).toBe(fitView(frame).scale);
  });

  it("lets a drawing that fits be dragged too", () => {
    const frame = { box, drawing: { width: 400, height: 200 } };
    expect(settle({ frame, view: { scale: 1, x: 500, y: -50 } })).toEqual({ scale: 1, x: 500, y: -50 });
  });

  it("never lets the drawing be dragged out of sight", () => {
    const frame = { box, drawing: { width: 2000, height: 100 } };
    expect(settle({ frame, view: { scale: 1, x: 9999, y: 9999 } })).toEqual({ scale: 1, x: 968, y: 568 });
    expect(settle({ frame, view: { scale: 1, x: -9999, y: 0 } }).x).toBe(80 - 2000);
  });
});

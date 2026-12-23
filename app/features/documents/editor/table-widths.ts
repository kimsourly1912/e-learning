import { COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN } from "#shared/documents/table-look";

// The arithmetic of a table's column widths (decision 0082), in whole pixels. Pure, so a drag can show each step and only
// its end is written to the document.

export const COLUMN_WIDTH_PRESETS = [
  { label: "Narrow", width: 120 },
  { label: "Medium", width: 200 },
  { label: "Wide", width: 320 },
] as const;

const clamp = (width: number) => Math.round(Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, width)));

export interface ResizeColumnOptions {
  widths: readonly number[];
  column: number;
  /** How far the column's right edge moves, in pixels. */
  delta: number;
  /** The table keeps its width: the next column gives or takes the room. */
  keepTotal: boolean;
}

/** The widths after a column's right edge moved. */
export function resizeColumn(options: ResizeColumnOptions) {
  const { widths, column, delta, keepTotal } = options;
  const next = widths[column + 1];
  const out = widths.map(clamp);
  if (!keepTotal || next === undefined) {
    out[column] = clamp(widths[column]! + delta);
    return out;
  }
  const both = out[column]! + out[column + 1]!;
  out[column] = Math.min(Math.max(both - COLUMN_WIDTH_MIN, COLUMN_WIDTH_MIN), clamp(widths[column]! + delta));
  out[column + 1] = clamp(both - out[column]!);
  return out;
}

/** Every column as wide as the others, in the same room. */
export function evenWidths(widths: readonly number[]) {
  const total = widths.reduce((sum, width) => sum + width, 0);
  return widths.map(() => clamp(total / widths.length));
}

/** The same proportions, no wider than `room`: what "Full page width" keeps, so the page can stretch it but not scroll it. */
export function widthsWithin(options: { widths: readonly number[]; room: number }) {
  const { widths, room } = options;
  const total = widths.reduce((sum, width) => sum + width, 0);
  return room > 0 && total > room ? widths.map((width) => clamp((width / total) * room)) : widths.map(clamp);
}

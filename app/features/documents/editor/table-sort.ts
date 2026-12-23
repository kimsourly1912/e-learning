// The order of a table's rows by one column (decision 0082). Pure: it takes the cells' text and gives back the places.

export type SortDirection = "ascending" | "descending";

const words = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const NUMBER = /^[-+]?\p{Sc}?\d+(?:\.\d+)?\p{Sc}?%?$/u;

/** `1,250`, `-3.5`, `$20` or `45%` as a number, or null. */
function numberOf(text: string) {
  const plain = text.replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, "").replaceAll(" ", "");
  return NUMBER.test(plain) ? Number(plain.replace(/[\p{Sc}%]/gu, "")) : null;
}

export interface SortedRowsOptions {
  /** Each row's text in the column. */
  values: readonly string[];
  direction: SortDirection;
  /** A dropdown's labels: its rows go in the order of its options, not of the alphabet. */
  order?: readonly string[];
}

/**
 * The old place of each row, in the new order. Numbers sort as numbers when the whole column is numbers. Rows with the
 * same value keep their order, and empty cells go last both ways.
 */
export function sortedRows(options: SortedRowsOptions) {
  const { values, direction, order } = options;
  const rows = values.map((value, index) => {
    const text = value.trim();
    const place = order?.indexOf(text) ?? -1;
    return { index, text, number: numberOf(text), place: place === -1 ? Number.MAX_SAFE_INTEGER : place };
  });
  const filled = rows.filter((row) => row.text !== "");
  const allNumbers = filled.every((row) => row.number !== null);
  const sign = direction === "ascending" ? 1 : -1;
  filled.sort((a, b) => {
    if (order && a.place !== b.place) return sign * (a.place - b.place);
    const difference = !order && allNumbers ? a.number! - b.number! : words.compare(a.text, b.text);
    return sign * difference || a.index - b.index;
  });
  return [...filled, ...rows.filter((row) => row.text === "")].map((row) => row.index);
}

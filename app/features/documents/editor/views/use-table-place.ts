import { TableMap, isInTable, selectedRect } from "@tiptap/pm/tables";
import type { NodeViewProps } from "@tiptap/vue-3";

// Where a table's rows and columns are on the page, and which cell the author points at or has the cursor in
// (decision 0082). Measured, as the browser sets the sizes; from the table view's own box, which its controls sit in.

export interface Span {
  start: number;
  size: number;
}
export interface CellPlace {
  row: number;
  column: number;
}

interface UseTablePlaceOptions {
  props: Pick<NodeViewProps, "editor" | "getPos" | "node">;
  root: Readonly<Ref<HTMLElement | null>>;
}

/** Stores a measurement only when it changed: a new one draws every control of the table again, a menu for each row. */
function store<T>(options: { place: Ref<T>; found: T }) {
  const { place, found } = options;
  if (JSON.stringify(place.value) !== JSON.stringify(found)) place.value = found;
}

export function useTablePlace(options: UseTablePlaceOptions) {
  const { props, root } = options;
  const columns = ref<Span[]>([]);
  const rows = ref<Span[]>([]);
  /** The part of the table that shows: a wide one scrolls inside its box. */
  const shown = ref<Span>({ start: 0, size: 0 });
  const pointed = ref<CellPlace | null>(null);
  const cursor = ref<CellPlace | null>(null);

  const tableElement = () => root.value?.querySelector("table") ?? null;

  function measure() {
    const box = root.value;
    const table = tableElement();
    if (!box || !table) return;
    const from = box.getBoundingClientRect();
    const across = table.getBoundingClientRect();
    store({ place: shown, found: { start: 0, size: Math.min(across.right - from.left, from.width) } });
    store({
      place: columns,
      found: [...(table.rows[0]?.cells ?? [])].map((cell) => {
        const rect = cell.getBoundingClientRect();
        return { start: rect.left - from.left, size: rect.width };
      }),
    });
    store({
      place: rows,
      found: [...table.rows].map((row) => {
        const rect = row.getBoundingClientRect();
        return { start: rect.top - from.top, size: rect.height };
      }),
    });
  }

  function point(event: PointerEvent) {
    const from = root.value?.getBoundingClientRect();
    if (!from) return;
    const at = (spans: Span[], place: number) => {
      const index = spans.findIndex((span) => place < span.start + span.size);
      return index === -1 ? spans.length - 1 : index;
    };
    const next = { row: at(rows.value, event.clientY - from.top), column: at(columns.value, event.clientX - from.left) };
    if (next.row !== pointed.value?.row || next.column !== pointed.value.column) pointed.value = next;
  }

  function followCursor() {
    const { state } = props.editor;
    const rect = isInTable(state) ? selectedRect(state) : null;
    const next = rect && rect.tableStart - 1 === props.getPos() ? { row: rect.top, column: rect.left } : null;
    if (next?.row !== cursor.value?.row || next?.column !== cursor.value?.column) cursor.value = next;
  }

  /** Where the cell at a row and column starts in the document. */
  function cellPos(place: CellPlace) {
    const map = TableMap.get(props.node);
    return props.getPos()! + 1 + map.map[place.row * map.width + place.column]!;
  }

  let observer: ResizeObserver | undefined;
  onMounted(() => {
    const table = tableElement();
    if (table && root.value && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(table);
      observer.observe(root.value);
    }
    props.editor.on("transaction", followCursor);
    void nextTick(() => {
      measure();
      followCursor();
    });
  });
  onBeforeUnmount(() => {
    observer?.disconnect();
    props.editor.off("transaction", followCursor);
  });
  watch(() => props.node, () => nextTick(measure));

  return { columns, rows, shown, pointed, cursor, measure, point, cellPos, tableElement };
}

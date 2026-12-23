<script setup lang="ts">
import { CellSelection, TableMap } from "@tiptap/pm/tables";
import { TextSelection } from "@tiptap/pm/state";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import type { DropdownMenuItem } from "@nuxt/ui";
import { tableWidthClass } from "#shared/documents/table-classes";
import { COLUMN_WIDTH_MIN, TABLE_OPTIONS_MAX, TABLE_OPTION_LABEL_MAX, cleanOptionLabel } from "#shared/documents/table-look";
import type { TableBorders, TableColor, TableLayout, TableOption } from "#shared/documents/table-look";
import { OPEN_OPTIONS_EVENT } from "~/features/documents/editor/table-commands";
import type { ColumnAlign, TableLookChange } from "~/features/documents/editor/table-commands";
import { cellMenu, columnMenu, lookItems, optionItems, rowMenu } from "~/features/documents/editor/table-menus";
import type { TableLookContext, TableMenuContext } from "~/features/documents/editor/table-menus";
import { evenWidths, resizeColumn, widthsWithin } from "~/features/documents/editor/table-widths";
import BlockBar from "./BlockBar.vue";
import TableColumnResizer from "./TableColumnResizer.vue";
import TableOptionsDialog from "./TableOptionsDialog.vue";
import { useCursorInside } from "./use-cursor-inside";
import { useTablePlace } from "./use-table-place";
import type { CellPlace } from "./use-table-place";

// A table (M24, decisions 0064 and 0082): as learners see it, with controls where you point. A grip on the column and the
// row of the cell pointed at (or with the cursor) opens its menu, a line at each column's edge resizes it, and a + adds a
// row or a column. A right-click opens the cell's menu; the bar's button and Shift+F10 open the same one, for a keyboard,
// a screen reader or a touch screen. What a menu item may do is asked of the editor's commands (table-commands.ts).

const props = defineProps(nodeViewProps);
const inside = useCursorInside(props);
const root = useTemplateRef<HTMLElement>("root");
const { columns, rows, shown, pointed, cursor, measure, point, cellPos, tableElement } = useTablePlace({ props, root });

const map = computed(() => TableMap.get(props.node));
const header = (column: number) => props.node.firstChild?.maybeChild(column);
const optionsOf = (column: number) => (header(column)?.attrs.options ?? null) as TableOption[] | null;
const cellNode = (place: CellPlace) => props.node.maybeChild(place.row)?.maybeChild(place.column);
const cellElement = (place: CellPlace) => props.editor.view.nodeDOM(cellPos(place)) as HTMLElement | null;

// ---- How wide: the document's widths, or those of the drag going on.
const layout = computed(() => props.node.attrs.layout as TableLayout | null);
const borders = computed(() => (props.node.attrs.borders ?? "all") as TableBorders);
const ownWidths = computed(() => {
  const found = Array.from({ length: map.value.width }, (_, column) => header(column)?.attrs.width as number | null);
  return found.every((width) => typeof width === "number") ? found : null;
});
const drag = ref<{ widths: number[]; layout: TableLayout | null } | null>(null);
const widths = computed(() => drag.value?.widths ?? ownWidths.value);
const tableClass = computed(() => tableWidthClass({ hasWidths: widths.value !== null, layout: drag.value ? drag.value.layout : layout.value }) ?? "w-full table-fixed");
/** The table fills the page: it has no widths of its own, or stretches them. */
const isFull = computed(() => layout.value === "full" || (layout.value === null && ownWidths.value === null));

/** Each column's width on the page now. */
function drawnWidths() {
  measure();
  return columns.value.map((column, index) => Math.max(COLUMN_WIDTH_MIN, Math.floor(column.size || (ownWidths.value?.[index] ?? 0))));
}

/** Puts the browser's cursor where the editor has it. */
function restoreCursor() {
  props.editor.view.focus();
}

function setLook(change: Omit<TableLookChange, "pos">) {
  const { view } = props.editor;
  // New widths draw the cells again, and the editor puts the browser's cursor back only while it has the focus. From a
  // column's line it hasn't, so the cursor goes back when the text gets the focus again.
  if (!view.hasFocus()) view.dom.addEventListener("focus", restoreCursor, { once: true });
  props.editor.commands.setTableLook({ pos: props.getPos()!, ...change });
}

/** The column whose edge has the pointer or the focus. Its line stays when the edge leaves the box, or the drag would never end. */
const held = ref<number | null>(null);
function release(event: PointerEvent) {
  // A line that also has the focus is let go when it loses it.
  if (event.currentTarget !== document.activeElement) held.value = null;
}

let before: number[] | null = null;
function resized(options: { column: number; delta: number; from: number[] }) {
  // A table as wide as the page stays so: the next column makes room. Its last edge is the table's own.
  const keepTotal = isFull.value && options.column < map.value.width - 1;
  return { widths: resizeColumn({ widths: options.from, column: options.column, delta: options.delta, keepTotal }), layout: keepTotal ? ("full" as const) : null };
}

function onDrag(options: { column: number; delta: number }) {
  before ??= drawnWidths();
  drag.value = resized({ ...options, from: before });
  void nextTick(measure);
}

function onDragEnd(keep: boolean) {
  // Written once, at the end: one step to undo.
  if (keep && drag.value) setLook(drag.value);
  drag.value = null;
  before = null;
  void nextTick(measure);
}

function nudge(options: { column: number; delta: number }) {
  setLook(resized({ ...options, from: drawnWidths() }));
}

/** As wide as each column's text on one line, up to a readable limit. Measured on a copy the author never sees. */
const FIT_MAX = 480;
function textWidths() {
  const table = tableElement();
  const copy = table?.cloneNode(true) as HTMLTableElement | undefined;
  if (!copy || !root.value) return drawnWidths();
  copy.querySelector("colgroup")?.remove();
  copy.className = "invisible absolute top-0 left-0 w-auto table-auto whitespace-nowrap";
  copy.setAttribute("aria-hidden", "true");
  controls.value?.append(copy);
  const found = [...(copy.rows[0]?.cells ?? [])].map((cell) => Math.min(FIT_MAX, Math.max(COLUMN_WIDTH_MIN, Math.ceil(cell.getBoundingClientRect().width))));
  copy.remove();
  return found;
}
const controls = useTemplateRef<HTMLElement>("controls");

function selectedColumns() {
  const { selection } = props.editor.state;
  if (selection instanceof CellSelection) {
    const start = props.getPos()! + 1;
    const rect = map.value.rectBetween(selection.$anchorCell.pos - start, selection.$headCell.pos - start);
    return { from: rect.left, to: rect.right };
  }
  const column = cursor.value?.column ?? 0;
  return { from: column, to: column + 1 };
}

function setWidth(width: number | "fit") {
  const { from, to } = selectedColumns();
  const text = width === "fit" ? textWidths() : null;
  const now = drawnWidths();
  setLook({ widths: now.map((each, column) => (column >= from && column < to ? (text ? text[column]! : (width as number)) : each)), layout: null });
  props.editor.commands.focus();
}

function fitColumn(column: number) {
  const text = textWidths()[column]!;
  setLook({ widths: drawnWidths().map((each, index) => (index === column ? text : each)), layout: null });
}

function distribute() {
  setLook({ widths: evenWidths(drawnWidths()), layout: isFull.value ? "full" : null });
  props.editor.commands.focus();
}

function setLayout(value: TableLayout) {
  if (value === "fit") setLook({ layout: "fit", widths: null });
  else if (ownWidths.value) setLook({ layout: "full", widths: widthsWithin({ widths: ownWidths.value, room: root.value?.clientWidth ?? 0 }) });
  else setLook({ layout: null });
  props.editor.commands.focus();
}

// ---- The menus. Opening a grip selects its column or row, which shows what the menu acts on and is what `can()` asks
// about.
const open = ref<string | null>(null);
const items = ref<DropdownMenuItem[][]>([]);
/** Where the menu with no button of its own opens, in the table's box: at the pointer, or under a cell. */
const beside = ref({ left: 0, top: 0, width: 0, height: 0 });
function openBeside(place: { left: number; top: number; width: number; height: number }) {
  const from = root.value!.getBoundingClientRect();
  beside.value = { left: place.left - from.left, top: place.top - from.top, width: place.width, height: place.height };
}
const choosing = ref(false);
const dialogOptions = ref<TableOption[]>([]);

const look = (): TableLookContext => ({
  layout: layout.value === "fit" ? "fit" : "full",
  custom: !isFull.value,
  borders: borders.value,
  setLayout,
  setBorders: (value) => {
    setLook({ borders: value === "all" ? null : value });
    props.editor.commands.focus();
  },
  distribute,
});

function context(place: CellPlace): TableMenuContext {
  return {
    editor: props.editor,
    // The header cell's alignment is the column's (table-commands.ts).
    align: (header(place.column)?.attrs.align ?? null) as ColumnAlign,
    fill: (cellNode(place)?.attrs.fill ?? null) as TableColor | null,
    options: optionsOf(place.column),
    setWidth,
    distribute,
    editOptions: () => editOptions(place.column),
  };
}

/** The column's options, or, for a column that isn't a dropdown yet, what its cells already say. */
function editOptions(column: number) {
  const said = props.node.children.slice(1).map((row) => cleanOptionLabel(row.maybeChild(column)?.textContent ?? ""));
  const found = [...new Set(said)].filter((label) => label !== "" && label.length <= TABLE_OPTION_LABEL_MAX).slice(0, TABLE_OPTIONS_MAX);
  dialogOptions.value = optionsOf(column) ?? found.map((label) => ({ label, color: "gray" }));
  choosing.value = true;
}

function saveOptions(change: { options: TableOption[]; renamed: Map<string, string> }) {
  props.editor.chain().focus().setColumnOptions(change).run();
}

function openColumn(column: number) {
  props.editor.commands.setCellSelection({ anchorCell: cellPos({ row: 0, column }), headCell: cellPos({ row: map.value.height - 1, column }) });
  items.value = columnMenu(context({ row: 0, column }));
}

function openRow(row: number) {
  props.editor.commands.setCellSelection({ anchorCell: cellPos({ row, column: 0 }), headCell: cellPos({ row, column: map.value.width - 1 }) });
  items.value = rowMenu(context({ row, column: 0 }));
}

function putCursor(place: CellPlace) {
  props.editor.commands.setTextSelection(cellPos(place) + 2);
}

/** The menu for the cell with the cursor; the first one when the cursor is somewhere else. */
function openCell() {
  if (!inside.value) putCursor({ row: 0, column: 0 });
  items.value = cellMenu({ ...context(cursor.value ?? { row: 0, column: 0 }), look: look() });
}

function openLook() {
  items.value = lookItems(look());
}

function openOptions(place: CellPlace) {
  const choices = optionsOf(place.column);
  const element = cellElement(place);
  if (!choices || !element || place.row === 0) return;
  if (cursor.value?.row !== place.row || cursor.value.column !== place.column) putCursor(place);
  items.value = optionItems({ editor: props.editor, choices, current: cellNode(place)?.textContent ?? "", editOptions: () => editOptions(place.column) });
  openBeside(element.getBoundingClientRect());
  open.value = "options";
}

function toggle(options: { key: string; value: boolean; fill?: () => void }) {
  const { key, value, fill } = options;
  if (value) {
    fill?.();
    open.value = key;
  } else if (open.value === key) {
    // Only its own: a menu that is closing can say so again after the next one has opened.
    open.value = null;
  }
}

function closeBeside(value: boolean) {
  if (!value && (open.value === "pointer" || open.value === "options")) open.value = null;
}

/** Where a click or a right-click was, in rows and columns. */
function placeOf(target: EventTarget | null): CellPlace | null {
  const cell = (target as Element | null)?.closest?.("th, td") as HTMLTableCellElement | null;
  if (!cell || !tableElement()?.contains(cell)) return null;
  return { row: (cell.parentElement as HTMLTableRowElement).rowIndex, column: cell.cellIndex };
}

/** The browser's own menu (paste, spelling) stays one key away, and stays on a touch screen, where it copies text. */
function onContextMenu(event: MouseEvent) {
  const place = placeOf(event.target);
  if (!place || event.shiftKey || (event as PointerEvent).pointerType === "touch") return;
  event.preventDefault();
  event.stopPropagation();
  const pos = cellPos(place);
  const { selection } = props.editor.state;
  const inSelection = selection instanceof CellSelection
    ? selection.ranges.some((range) => range.$from.pos === pos + 1)
    : selection.from > pos && selection.to < pos + (cellNode(place)?.nodeSize ?? 0);
  if (!inSelection) putCursor(place);
  items.value = cellMenu({ ...context(place), look: look() });
  openBeside({ left: event.clientX, top: event.clientY, width: 0, height: 0 });
  open.value = "pointer";
}

/** A press on a button is the button's. TipTap keeps the editor out of it only when the target is the button itself: on
 *  the icon inside, the editor would put its cursor beside the table and the menu would close. */
function onMousedown(event: MouseEvent) {
  if ((event.target as Element).closest("button")) event.stopPropagation();
}

function onClick(event: MouseEvent) {
  const place = placeOf(event.target);
  if (place && !(props.editor.state.selection instanceof CellSelection)) openOptions(place);
}

/** Tab moves between cells, so the menu has a key of its own: the usual one for a menu about where you are. */
function onKeydown(event: KeyboardEvent) {
  if (!inside.value || !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) return;
  event.preventDefault();
  toggle({ key: "bar", value: true, fill: openCell });
}

function onOptionsKey() {
  if (cursor.value) openOptions(cursor.value);
}

onMounted(() => {
  props.editor.view.dom.addEventListener("keydown", onKeydown);
  props.editor.view.dom.addEventListener(OPEN_OPTIONS_EVENT, onOptionsKey);
});
onBeforeUnmount(() => {
  props.editor.view.dom.removeEventListener("keydown", onKeydown);
  props.editor.view.dom.removeEventListener(OPEN_OPTIONS_EVENT, onOptionsKey);
});

/** Back to the text, not to a grip that may be gone. Not when the next menu has opened while this one faded out: focus
 *  leaving that menu would close it. Nor when the options' box has opened: it has the focus. */
const MENU_CONTENT = {
  onCloseAutoFocus: (event: Event) => {
    event.preventDefault();
    if (open.value === null && !choosing.value) props.editor.commands.focus();
  },
};

/** The + buttons: a row under the last one, or a column after it, with the cursor in its first new cell. */
function add(name: "addRowAfter" | "addColumnAfter") {
  const pos = props.getPos()!;
  const last = { row: map.value.height - 1, column: map.value.width - 1 };
  const row = name === "addRowAfter" ? last.row : 0;
  const chain = props.editor.chain().focus().setTextSelection(cellPos({ row, column: last.column }) + 2);
  chain[name]()
    .command(({ tr }) => {
      const table = TableMap.get(tr.doc.nodeAt(pos)!);
      const cell = name === "addRowAfter" ? (table.height - 1) * table.width : table.width - 1;
      tr.setSelection(TextSelection.create(tr.doc, pos + 1 + table.map[cell]! + 2));
      return true;
    })
    .run();
}

// ---- What shows: the controls of the cell pointed at, and of the one with the cursor.
const FADE = "transition-opacity motion-reduce:transition-none";
const HIDDEN = "opacity-0 hover:opacity-100 focus-visible:opacity-100";
const right = computed(() => shown.value.start + shown.value.size);

function gripClass(options: { key: string; kind: "row" | "column"; index: number }) {
  const { key, kind, index } = options;
  const near = open.value === key || pointed.value?.[kind] === index || cursor.value?.[kind] === index;
  return [FADE, near ? "opacity-100" : HIDDEN];
}
const addClass = computed(() => [FADE, inside.value || props.selected || pointed.value ? "opacity-100" : HIDDEN]);

const middle = (span: { start: number; size: number } | undefined) => (span ? span.start + span.size / 2 : 0);
/** A wide table scrolls, and its controls with it: those outside its box are left out. */
const inView = (place: number) => place >= 0 && place <= right.value + 1;
const edge = (column: number) => (columns.value[column]?.start ?? 0) + (columns.value[column]?.size ?? 0);

/** The dropdown cells, whose button opens the list. */
const choiceCells = computed(() =>
  Array.from({ length: map.value.width }, (_, column) => column)
    .filter((column) => optionsOf(column) !== null)
    .flatMap((column) => Array.from({ length: map.value.height - 1 }, (_, row) => ({ row: row + 1, column }))));

function choiceLabel(place: CellPlace) {
  const name = header(place.column)?.textContent.trim() || `Column ${place.column + 1}`;
  return `${name}, row ${place.row + 1}: ${cellNode(place)?.textContent.trim() || "nothing chosen"}. Change`;
}
</script>

<template>
  <NodeViewWrapper>
    <div
      ref="root"
      class="group/block relative"
      data-testid="table-block"
      @pointerenter="measure"
      @pointermove="point"
      @pointerleave="pointed = null"
      @mousedown="onMousedown"
      @contextmenu="onContextMenu"
      @click="onClick"
    >
      <BlockBar
        node="table"
        :attrs="node.attrs"
        :shown="selected || inside || open === 'bar' || open === 'look'"
        above
      >
        <template #actions>
          <UDropdownMenu
            :open="open === 'look'"
            :items="items"
            :modal="false"
            :content="{ ...MENU_CONTENT, align: 'end' }"
            @update:open="toggle({ key: 'look', value: $event, fill: openLook })"
          >
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-sliders-horizontal"
              aria-label="Table layout"
              data-testid="table-look"
            />
          </UDropdownMenu>
          <UDropdownMenu
            :open="open === 'bar'"
            :items="items"
            :modal="false"
            :content="{ ...MENU_CONTENT, align: 'end' }"
            @update:open="toggle({ key: 'bar', value: $event, fill: openCell })"
          >
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-lucide-table-properties"
              aria-label="Table actions"
              aria-keyshortcuts="Shift+F10"
              data-testid="table-actions"
            />
          </UDropdownMenu>
        </template>
      </BlockBar>

      <div
        class="-m-px overflow-x-auto p-px"
        @scroll="measure"
      >
        <table
          :class="tableClass"
          :data-borders="borders"
        >
          <colgroup
            v-if="widths"
            contenteditable="false"
          >
            <col
              v-for="(width, column) in widths"
              :key="column"
              :style="{ width: `${width}px` }"
            >
          </colgroup>
          <NodeViewContent as="tbody" />
        </table>
      </div>

      <div
        ref="controls"
        contenteditable="false"
      >
        <template
          v-for="column in map.width"
          :key="`edge-${column}`"
        >
          <TableColumnResizer
            v-if="inView(edge(column - 1)) || held === column"
            :column="column"
            :width="widths?.[column - 1] ?? columns[column - 1]?.size ?? 0"
            :left="Math.min(edge(column - 1), right)"
            @pointerdown="held = column"
            @pointerup="release"
            @pointercancel="release"
            @focus="held = column"
            @blur="held = null"
            @drag="onDrag({ column: column - 1, delta: $event })"
            @end="onDragEnd"
            @nudge="nudge({ column: column - 1, delta: $event })"
            @fit="fitColumn(column - 1)"
          />
        </template>
        <template
          v-for="place in choiceCells"
          :key="`choice-${place.row}-${place.column}`"
        >
          <UButton
            v-if="inView(edge(place.column))"
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-chevron-down"
            class="absolute z-10 -translate-x-full -translate-y-1/2 p-0.5"
            :style="{ left: `${edge(place.column) - 6}px`, top: `${middle(rows[place.row])}px` }"
            :aria-label="choiceLabel(place)"
            aria-haspopup="menu"
            :aria-expanded="open === 'options' && cursor?.row === place.row && cursor?.column === place.column"
            data-testid="cell-options"
            @click.stop="openOptions(place)"
          />
        </template>
        <UDropdownMenu
          v-for="column in map.width"
          :key="`column-${column}`"
          :open="open === `column-${column}`"
          :items="items"
          :modal="false"
          :content="MENU_CONTENT"
          @update:open="toggle({ key: `column-${column}`, value: $event, fill: () => openColumn(column - 1) })"
        >
          <UButton
            v-show="inView(middle(columns[column - 1]))"
            color="neutral"
            variant="outline"
            size="xs"
            icon="i-lucide-grip-horizontal"
            class="absolute top-0 z-20 h-4 w-7 -translate-x-1/2 -translate-y-1/2 justify-center p-0"
            :class="gripClass({ key: `column-${column}`, kind: 'column', index: column - 1 })"
            :style="{ left: `${middle(columns[column - 1])}px` }"
            :aria-label="`Column ${column} actions`"
            data-testid="column-grip"
          />
        </UDropdownMenu>
        <UDropdownMenu
          v-for="row in node.childCount"
          :key="`row-${row}`"
          :open="open === `row-${row}`"
          :items="items"
          :modal="false"
          :content="{ ...MENU_CONTENT, side: 'left' }"
          @update:open="toggle({ key: `row-${row}`, value: $event, fill: () => openRow(row - 1) })"
        >
          <UButton
            color="neutral"
            variant="outline"
            size="xs"
            icon="i-lucide-grip-vertical"
            class="absolute left-0 z-20 h-7 w-4 -translate-x-1/2 -translate-y-1/2 justify-center p-0"
            :class="gripClass({ key: `row-${row}`, kind: 'row', index: row - 1 })"
            :style="{ top: `${middle(rows[row - 1])}px` }"
            :aria-label="row === 1 ? 'Header row actions' : `Row ${row} actions`"
            data-testid="row-grip"
          />
        </UDropdownMenu>
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-lucide-plus"
          class="absolute inset-y-0 ml-2 w-5 justify-center p-0"
          :class="addClass"
          :style="{ left: `${right}px` }"
          aria-label="Add a column"
          data-testid="add-column"
          @click="add('addColumnAfter')"
        />
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-lucide-plus"
          class="absolute top-full left-0 mt-0.5 h-4 justify-center p-0"
          :class="addClass"
          :style="{ width: `${shown.size}px` }"
          aria-label="Add a row"
          data-testid="add-row"
          @click="add('addRowAfter')"
        />
        <!-- The menu that opens beside the pointer or a cell. -->
        <UDropdownMenu
          :open="open === 'pointer' || open === 'options'"
          :items="items"
          :modal="false"
          :content="{ ...MENU_CONTENT, align: 'start', sideOffset: 2 }"
          @update:open="closeBeside"
        >
          <span
            class="pointer-events-none absolute"
            tabindex="-1"
            :aria-label="open === 'options' ? 'Options' : 'Cell actions'"
            :style="{ left: `${beside.left}px`, top: `${beside.top}px`, width: `${beside.width}px`, height: `${beside.height}px` }"
          />
        </UDropdownMenu>
      </div>
      <TableOptionsDialog
        v-model:open="choosing"
        :options="dialogOptions"
        @save="saveOptions"
      />
    </div>
  </NodeViewWrapper>
</template>

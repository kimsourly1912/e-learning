<script setup lang="ts">
import { TextSelection } from "@tiptap/pm/state";
import { TableMap } from "@tiptap/pm/tables";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import type { DropdownMenuItem } from "@nuxt/ui";
import type { ColumnAlign } from "~/features/documents/editor/table-commands";
import BlockBar from "./BlockBar.vue";
import { useCursorInside } from "./use-cursor-inside";

// A table (M24, decision 0064): as learners see it, with a grip on each column and row that opens its menu, and a + on
// the right and bottom edges. They show on hover or when the cursor is in the table. The block bar's button (Shift+F10
// from a cell) has the same actions for the cell with the cursor. What a menu item may do is asked of the editor's own
// commands (table-commands.ts), which keep the table within what Markdown can hold.

const props = defineProps(nodeViewProps);
const inside = useCursorInside(props);

const map = computed(() => TableMap.get(props.node));
/** The header cell's alignment is the column's (table-commands.ts). */
const columnAlign = (column: number) => (props.node.firstChild?.maybeChild(column)?.attrs.align ?? null) as ColumnAlign;

interface CellAtOptions {
  row: number;
  column: number;
}

/** Where the cell at a row and column starts in the document. */
function cellAt(options: CellAtOptions) {
  const { row, column } = options;
  const pos = props.getPos()!;
  return pos + 1 + map.value.map[row * map.value.width + column]!;
}

// ---- Where the grips go: measured, as the browser sets the rows' heights.
interface Span {
  start: number;
  size: number;
}
const root = useTemplateRef<HTMLElement>("root");
const columns = ref<Span[]>([]);
const rows = ref<Span[]>([]);

function measure() {
  const box = root.value;
  const table = box?.querySelector("table");
  if (!box || !table) return;
  const from = box.getBoundingClientRect();
  columns.value = [...(table.rows[0]?.cells ?? [])].map((cell) => {
    const rect = cell.getBoundingClientRect();
    return { start: rect.left - from.left, size: rect.width };
  });
  rows.value = [...table.rows].map((row) => {
    const rect = row.getBoundingClientRect();
    return { start: rect.top - from.top, size: rect.height };
  });
}

let observer: ResizeObserver | undefined;
onMounted(() => {
  const table = root.value?.querySelector("table");
  if (table && typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(measure);
    observer.observe(table);
  }
  props.editor.view.dom.addEventListener("keydown", onKeydown);
  void nextTick(measure);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  props.editor.view.dom.removeEventListener("keydown", onKeydown);
});
watch(() => props.node, () => nextTick(measure));

const middle = (span: Span | undefined) => `${span ? span.start + span.size / 2 : 0}px`;

// ---- The menus. Opening a grip selects its column or row, which shows what the menu acts on and is what `can()` asks
// about.
const open = ref<string | null>(null);
const items = ref<DropdownMenuItem[][]>([]);

type TableCommand = "addRowBefore" | "addRowAfter" | "addColumnBefore" | "addColumnAfter" | "deleteRow" | "deleteColumn" | "deleteTable";

function command(options: { label: string; icon: string; name: TableCommand; color?: "error" }): DropdownMenuItem {
  const { label, icon, name, color } = options;
  return { label, icon, color, disabled: !props.editor.can()[name](), onSelect: () => void props.editor.chain().focus()[name]().run() };
}

function alignItems(current: ColumnAlign): DropdownMenuItem[] {
  return (["left", "center", "right", null] as const).map((align) => ({
    label: align === null ? "No alignment" : `Align ${align}`,
    type: "checkbox",
    checked: current === align,
    onUpdateChecked: () => void props.editor.chain().focus().setColumnAlign(align).run(),
  }));
}

const rowItems = () => [
  command({ label: "Insert a row above", icon: "i-lucide-arrow-up-to-line", name: "addRowBefore" }),
  command({ label: "Insert a row below", icon: "i-lucide-arrow-down-to-line", name: "addRowAfter" }),
];
const insertColumnItems = () => [
  command({ label: "Insert a column left", icon: "i-lucide-arrow-left-to-line", name: "addColumnBefore" }),
  command({ label: "Insert a column right", icon: "i-lucide-arrow-right-to-line", name: "addColumnAfter" }),
];
const deleteRowItem = () => command({ label: "Delete row", icon: "i-lucide-trash-2", name: "deleteRow", color: "error" });
const deleteColumnItem = () => command({ label: "Delete column", icon: "i-lucide-trash-2", name: "deleteColumn", color: "error" });
const deleteTableItem = () => command({ label: "Delete table", icon: "i-lucide-trash", name: "deleteTable", color: "error" });

function openColumn(column: number) {
  props.editor.commands.setCellSelection({ anchorCell: cellAt({ row: 0, column }), headCell: cellAt({
    row: map.value.height - 1,
    column,
  }) });
  items.value = [insertColumnItems(), alignItems(columnAlign(column)), [deleteColumnItem(), deleteTableItem()]];
}

function openRow(row: number) {
  props.editor.commands.setCellSelection({ anchorCell: cellAt({ row, column: 0 }), headCell: cellAt({
    row,
    column: map.value.width - 1,
  }) });
  items.value = [rowItems(), [deleteRowItem(), deleteTableItem()]];
}

/** The bar's menu: the row and the column of the cell with the cursor. */
function openBar() {
  const { $from } = props.editor.state.selection;
  let column = 0;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.spec.tableRole === "row") column = $from.index(depth);
  }
  items.value = [rowItems(), insertColumnItems(), alignItems(columnAlign(column)), [deleteRowItem(), deleteColumnItem(), deleteTableItem()]];
}

function toggle(options: { key: string; value: boolean; fill: () => void }) {
  const { key, value, fill } = options;
  if (value) {
    fill();
    open.value = key;
  } else if (open.value === key) {
    // Only its own: a menu that is closing can say so again after the next one has opened.
    open.value = null;
  }
}

/** Tab moves between cells, so the menu has a key of its own: the usual one for a menu about where you are. */
function onKeydown(event: KeyboardEvent) {
  if (!inside.value || !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) return;
  event.preventDefault();
  toggle({ key: "bar", value: true, fill: openBar });
}

/** Back to the text, not to a grip that may be gone. Not when the next menu has opened while this one faded out: focus
 *  leaving that menu would close it. */
const MENU_CONTENT = {
  onCloseAutoFocus: (event: Event) => {
    event.preventDefault();
    if (open.value === null) props.editor.commands.focus();
  },
};

/** The + buttons: a row under the last one, or a column after it, with the cursor in its first new cell. */
function add(name: "addRowAfter" | "addColumnAfter") {
  const pos = props.getPos()!;
  const last = { row: map.value.height - 1, column: map.value.width - 1 };
  const row = name === "addRowAfter" ? last.row : 0;
  const chain = props.editor.chain().focus().setTextSelection(cellAt({ row, column: last.column }) + 2);
  chain[name]()
    .command(({ tr }) => {
      const table = TableMap.get(tr.doc.nodeAt(pos)!);
      const cell = name === "addRowAfter" ? (table.height - 1) * table.width : table.width - 1;
      tr.setSelection(TextSelection.create(tr.doc, pos + 1 + table.map[cell]! + 2));
      return true;
    })
    .run();
}

const fade = computed(() => [
  "transition-opacity motion-reduce:transition-none",
  inside.value || props.selected || open.value ? "opacity-100" : "opacity-0 group-hover/block:opacity-100 focus-visible:opacity-100",
]);
</script>

<template>
  <NodeViewWrapper>
    <div
      ref="root"
      class="group/block relative"
      data-testid="table-block"
      @pointerenter="measure"
    >
      <BlockBar
        node="table"
        :attrs="node.attrs"
        :shown="selected || inside || open === 'bar'"
        above
      >
        <template #actions>
          <UDropdownMenu
            :open="open === 'bar'"
            :items="items"
            :modal="false"
            :content="{ ...MENU_CONTENT, align: 'end' }"
            @update:open="toggle({ key: 'bar', value: $event, fill: openBar })"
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

      <table>
        <NodeViewContent as="tbody" />
      </table>

      <div contenteditable="false">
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
            color="neutral"
            variant="outline"
            size="xs"
            icon="i-lucide-grip-horizontal"
            class="absolute top-0 h-4 w-7 -translate-x-1/2 -translate-y-1/2 justify-center p-0"
            :class="fade"
            :style="{ left: middle(columns[column - 1]) }"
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
            class="absolute left-0 h-7 w-4 -translate-x-1/2 -translate-y-1/2 justify-center p-0"
            :class="fade"
            :style="{ top: middle(rows[row - 1]) }"
            :aria-label="row === 1 ? 'Header row actions' : `Row ${row} actions`"
            data-testid="row-grip"
          />
        </UDropdownMenu>
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-lucide-plus"
          class="absolute inset-y-0 left-full ml-2 w-5 justify-center p-0"
          :class="fade"
          aria-label="Add a column"
          data-testid="add-column"
          @click="add('addColumnAfter')"
        />
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-lucide-plus"
          class="absolute inset-x-0 top-full mt-0.5 h-4 justify-center p-0"
          :class="fade"
          aria-label="Add a row"
          data-testid="add-row"
          @click="add('addRowAfter')"
        />
      </div>
    </div>
  </NodeViewWrapper>
</template>

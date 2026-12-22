<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import type { Editor } from "@tiptap/vue-3";
import { moveTarget } from "./block-moves";
import type { MoveDirection } from "./block-moves";
import { turnIntoTargets } from "./turn-into";

// What shows beside the block being pointed at (M17, M25): + adds a block under it, from the same menu as typing "/",
// and the grip drags it. The grip's menu turns it into another kind, moves it (also Alt+Shift+Up and Down, see
// block-moves.ts), duplicates and deletes it.

const props = defineProps<{ editor: Editor }>();

/** The top-level block the handle is beside. */
const selected = ref<{ pos: number } | null>(null);
const open = ref(false);

/** Built while the menu is open: finding what a block can turn into tries each kind. */
const items = computed<DropdownMenuItem[][]>(() => {
  const pos = selected.value?.pos;
  if (!open.value || pos === undefined) return [];
  const targets = turnIntoTargets({ editor: props.editor, pos });
  const turnMenu: DropdownMenuItem = {
    label: "Turn into",
    icon: "i-lucide-replace",
    children: targets.map((target) => ({ label: target.label, icon: target.icon, onSelect: () => turn({ pos, target: target.id }) })),
  };
  return [
    [
      ...(targets.length > 0 ? [turnMenu] : []),
      { label: "Move up", icon: "i-lucide-arrow-up", kbds: ["alt", "shift", "arrowup"], onSelect: () => move({ pos, direction: "up" }) },
      { label: "Move down", icon: "i-lucide-arrow-down", kbds: ["alt", "shift", "arrowdown"], onSelect: () => move({ pos, direction: "down" }) },
      { label: "Duplicate", icon: "i-lucide-copy", onSelect: () => duplicate(pos) },
    ],
    [{ label: "Delete", icon: "i-lucide-trash-2", color: "error", onSelect: () => remove(pos) }],
  ];
});

function setOpen(value: boolean) {
  open.value = value;
  // The handle stays on its block while its menu is open.
  props.editor.commands.setMeta("lockDragHandle", value);
}

/** A new line under the block with "/" typed, which opens the block menu there. */
function addBelow(pos: number) {
  const node = props.editor.state.doc.nodeAt(pos);
  if (!node) return;
  props.editor.chain().focus().insertContentAt(pos + node.nodeSize, { type: "paragraph", content: [{ type: "text", text: "/" }] }).run();
}

// The handle reports only a node it hasn't seen, so after a change the block's new place is set here, and the menu's next
// action acts on it and not on what took its old place.

function turn(options: { pos: number; target: string }) {
  const { pos, target } = options;
  if (!props.editor.chain().focus().turnInto({ target, pos }).run()) return;
  // A list may have joined the one above: the block that holds that place now.
  selected.value = { pos: props.editor.state.doc.resolve(pos + 1).before(1) };
}

function move(options: { pos: number; direction: MoveDirection }) {
  const { pos, direction } = options;
  const target = moveTarget({ doc: props.editor.state.doc, pos, direction });
  if (target === null || !props.editor.chain().focus().moveBlock({ direction, pos }).run()) return;
  selected.value = { pos: target };
}

function duplicate(pos: number) {
  const node = props.editor.state.doc.nodeAt(pos);
  if (node) props.editor.chain().focus().insertContentAt(pos + node.nodeSize, node.toJSON()).run();
}

function remove(pos: number) {
  const node = props.editor.state.doc.nodeAt(pos);
  if (node) props.editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
}
</script>

<template>
  <UEditorDragHandle
    v-slot="{ ui, onClick }"
    :editor="editor"
    @hover="selected = $event"
    @node-change="selected = $event"
  >
    <!-- Its own click: the handle's would select the block instead. -->
    <UButton
      color="neutral"
      variant="ghost"
      size="sm"
      icon="i-lucide-plus"
      aria-label="Add a block below"
      :class="ui.handle()"
      class="cursor-pointer"
      data-testid="block-add"
      @click.stop="addBelow(onClick()?.pos ?? selected?.pos ?? -1)"
    />
    <UDropdownMenu
      :items="items"
      :modal="false"
      :content="{ side: 'left' }"
      @update:open="setOpen"
    >
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-grip-vertical"
        aria-label="Move or change this block"
        :class="ui.handle()"
        data-testid="block-handle"
      />
    </UDropdownMenu>
  </UEditorDragHandle>
</template>

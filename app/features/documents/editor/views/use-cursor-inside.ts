import type { NodeViewProps } from "@tiptap/vue-3";

// Whether the text cursor is inside this block (decision 0064). CSS can't tell: focus stays on the editor's one
// editable element, wherever the cursor is, so a keyboard author's block bar shows by the selection.

export function useCursorInside(props: Pick<NodeViewProps, "editor" | "getPos" | "node">) {
  const inside = ref(false);

  function check() {
    const pos = props.getPos();
    if (pos === undefined) return;
    const { from, to } = props.editor.state.selection;
    inside.value = from > pos && to < pos + props.node.nodeSize;
  }

  onMounted(() => {
    props.editor.on("transaction", check);
    // The view is put in the document just after it is drawn: its position is known then.
    void nextTick(check);
  });
  onBeforeUnmount(() => props.editor.off("transaction", check));
  return inside;
}

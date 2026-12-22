import type { NodeViewProps } from "@tiptap/vue-3";
import { hasProblems } from "~/features/documents/editor/block-problems";
import { shownTab, tabPos } from "~/features/documents/editor/tabbed-blocks";

// The tab strip's side of a tabbed block (M25): which child shows and which have problems, read again after every
// change, and the changes the strip can make.

export function useShownTab(props: Pick<NodeViewProps, "editor" | "getPos" | "node">) {
  const shown = ref(0);
  const broken = ref<boolean[]>([]);

  /** Where the n-th child starts, or undefined when the block is gone. */
  function childPos(index: number) {
    const pos = props.getPos();
    return pos === undefined || index >= props.node.childCount ? undefined : tabPos({ block: props.node, pos, index });
  }

  function check() {
    const pos = props.getPos();
    if (pos === undefined) return;
    const { state } = props.editor;
    shown.value = shownTab({ state, pos });
    broken.value = Array.from({ length: props.node.childCount }, (_, index) => {
      const from = tabPos({ block: props.node, pos, index });
      return hasProblems({ state, from, to: from + props.node.child(index).nodeSize });
    });
  }

  function show(index: number) {
    const pos = childPos(index);
    if (pos !== undefined) props.editor.commands.showTab(pos);
  }

  function add(content: { type: string; content?: { type: string }[] }) {
    const pos = props.getPos();
    if (pos === undefined) return;
    props.editor.chain().focus().insertContentAt(pos + props.node.nodeSize - 1, content).run();
  }

  function removeShown() {
    const pos = childPos(shown.value);
    if (pos === undefined || props.node.childCount <= 1) return;
    props.editor.chain().focus().deleteRange({ from: pos, to: pos + props.node.child(shown.value).nodeSize }).run();
  }

  onMounted(() => {
    props.editor.on("transaction", check);
    void nextTick(check);
  });
  onBeforeUnmount(() => props.editor.off("transaction", check));
  return { shown, broken, childPos, show, add, removeShown };
}

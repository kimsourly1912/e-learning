<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockFrame from "./BlockFrame.vue";
import BlockProps from "./BlockProps.vue";

// One tab of `::tabs`: its label field, its content, and a button to remove it (not the last one).

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const onlyTab = computed(() => {
  const position = props.getPos();
  if (position === undefined) return true;
  return props.editor.state.doc.resolve(position).parent.childCount <= 1;
});

function update(change: PropChange) {
  props.updateAttributes({ [change.key]: change.value });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      :label="node.attrs.label ? `Tab: ${node.attrs.label}` : 'Tab'"
      icon="i-lucide-panel-top"
      :problems="problems"
      :selected="selected"
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-trash-2"
          label="Remove tab"
          :disabled="onlyTab"
          data-testid="remove-tab"
          @click="deleteNode"
        />
      </template>
      <template #fields>
        <BlockProps
          node="tabsItem"
          :attrs="node.attrs"
          @update="update"
        />
      </template>
      <NodeViewContent />
    </BlockFrame>
  </NodeViewWrapper>
</template>

<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "../block-problems";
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

function update(key: string, value: unknown) {
  props.updateAttributes({ [key]: value });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      :label="`Tab: ${node.attrs.label ?? ''}`"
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

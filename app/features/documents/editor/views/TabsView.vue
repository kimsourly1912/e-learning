<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import BlockFrame from "./BlockFrame.vue";

// `::tabs` (M17): the tabs listed one under the other, each with its label field (TabsItemView), and a button to add one.
// The learner sees them as tabs; the author edits them all at once.

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));

function addTab() {
  const position = props.getPos();
  if (position === undefined) return;
  const label = `Tab ${props.node.childCount + 1}`;
  props.editor
    .chain()
    .focus()
    .insertContentAt(position + props.node.nodeSize - 1, { type: "tabsItem", attrs: { label }, content: [{ type: "paragraph" }] })
    .run();
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      label="Tabs"
      icon="i-lucide-panels-top-left"
      :problems="problems"
      :selected="selected"
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-plus"
          label="Add tab"
          data-testid="add-tab"
          @click="addTab"
        />
      </template>
      <NodeViewContent class="space-y-3" />
    </BlockFrame>
  </NodeViewWrapper>
</template>

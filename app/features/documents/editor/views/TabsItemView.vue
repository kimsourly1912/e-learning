<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import BlockFrame from "./BlockFrame.vue";

// One tab's content. Its label, and adding and removing tabs, are the tab strip's (TabsView).

const props = defineProps(nodeViewProps);
const problems = computed(() => problemsOf(props.decorations));
</script>

<template>
  <NodeViewWrapper data-testid="tab-content">
    <BlockFrame
      :problems="problems"
      :selected="selected"
    >
      <NodeViewContent class="*:my-1.5 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" />
    </BlockFrame>
  </NodeViewWrapper>
</template>

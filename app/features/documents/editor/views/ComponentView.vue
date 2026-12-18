<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { blockFields } from "~/features/documents/editor/block-fields";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockFrame from "./BlockFrame.vue";
import BlockProps from "./BlockProps.vue";

// Every component block with no view of its own (steps, prompt, collapsible, code group): its catalog label and icon,
// its props form from the catalog and its content. A new catalog component works here with no editor code.

const props = defineProps(nodeViewProps);

const block = computed(() => DOCUMENT_BLOCKS.find((candidate) => candidate.elements.some((element) => element.node === props.node.type.name)));
const label = computed(() => block.value?.label ?? props.node.type.name);
const icon = computed(() => block.value?.insert?.icon ?? "i-lucide-square");
const hasFields = computed(() => blockFields(props.node.type.name).length > 0);
const problems = computed(() => problemsOf(props.decorations));

function update(change: PropChange) {
  props.updateAttributes({ [change.key]: change.value });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      :label="label"
      :icon="icon"
      :problems="problems"
      :selected="selected"
    >
      <template
        v-if="hasFields"
        #fields
      >
        <BlockProps
          :node="node.type.name"
          :attrs="node.attrs"
          @update="update"
        />
      </template>
      <NodeViewContent />
    </BlockFrame>
  </NodeViewWrapper>
</template>

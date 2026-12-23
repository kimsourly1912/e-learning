<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";
import { useCursorInside } from "./use-cursor-inside";

// A component block with no view of its own yet: its catalog label and icon, its content, and its settings from the
// catalog in the block bar. A new catalog component works here with no editor code.

const props = defineProps(nodeViewProps);

const block = computed(() => DOCUMENT_BLOCKS.find((candidate) => candidate.elements.some((element) => element.node === props.node.type.name)));
const problems = computed(() => problemsOf(props.decorations));
const inside = useCursorInside(props);

function update(change: PropChange) {
  props.updateAttributes({ [change.key]: change.value });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      class="my-5"
      :problems="problems"
      :selected="selected"
    >
      <div
        class="group/block relative border border-default bg-default p-3"
        data-testid="component-block"
      >
        <BlockBar
          :node="node.type.name"
          :attrs="node.attrs"
          :shown="selected || inside"
          @update="update"
        />
        <p
          class="mb-2 flex items-center gap-2 text-xs font-medium text-muted"
          contenteditable="false"
        >
          <UIcon
            :name="block?.insert?.icon ?? 'i-lucide-square'"
            class="size-4"
          />
          {{ block?.label ?? node.type.name }}
        </p>
        <NodeViewContent />
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>

<script setup lang="ts">
import theme from "#build/ui/prose/steps";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";
import { useCursorInside } from "./use-cursor-inside";

// `::steps` (M25): the lesson page's numbered line, from its own theme, so the numbers are the same. An empty step
// heading keeps its number (the editor's "Heading 3" hint would take its place in the circle).

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const inside = useCursorInside(props);
const classes = computed(() => [theme.base, theme.variants.level[(props.node.attrs.level ?? "3") as keyof typeof theme.variants.level]]);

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
        class="group/block relative"
        data-testid="steps-block"
      >
        <BlockBar
          node="steps"
          :attrs="node.attrs"
          :shown="selected || inside"
          above
          @update="update"
        />
        <NodeViewContent
          class="[&>*+p]:mt-5 [&>.is-empty]:before:h-7! [&>.is-empty]:before:[content:counter(step)]!"
          :class="classes"
        />
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>

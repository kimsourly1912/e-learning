<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import LessonMermaid from "~/features/documents/LessonMermaid.vue";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockFrame from "./BlockFrame.vue";
import BlockProps from "./BlockProps.vue";

// A code block, and a Mermaid diagram, which is the same block in the `mermaid` language (M17). A code block has a
// language, a file name and highlighted lines, set in the fields; a diagram has only its text, with the drawing under
// it (the same component the lesson page uses, redrawn a moment after the text stops changing).

const props = defineProps(nodeViewProps);

const isDiagram = computed(() => props.node.attrs.language === "mermaid");
const problems = computed(() => problemsOf(props.decorations));
const DRAW_DELAY_MS = 500;
const source = ref(props.node.textContent);
let timer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => props.node.textContent,
  (text) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      source.value = text;
    }, DRAW_DELAY_MS);
  },
);
onBeforeUnmount(() => clearTimeout(timer));

function update(change: PropChange) {
  props.updateAttributes({ [change.key]: change.value });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      :label="isDiagram ? 'Diagram (Mermaid)' : 'Code'"
      :icon="isDiagram ? 'i-lucide-git-fork' : 'i-lucide-code-xml'"
      :problems="problems"
      :selected="selected"
    >
      <template #fields>
        <BlockProps
          node="codeBlock"
          :attrs="node.attrs"
          :only="isDiagram ? ['language'] : undefined"
          @update="update"
        />
      </template>
      <pre
        class="shiki-code overflow-x-auto bg-muted p-3 text-sm leading-6"
        :data-language="node.attrs.language ?? undefined"
      ><NodeViewContent as="code" /></pre>
      <div
        v-if="isDiagram && source.trim() !== ''"
        contenteditable="false"
        data-testid="mermaid-preview"
      >
        <LessonMermaid :source="source" />
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>

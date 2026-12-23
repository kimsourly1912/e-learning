<script setup lang="ts">
import theme from "#build/ui/prose/prompt";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { useCopy } from "~/features/documents/composables/use-copy";
import { problemsOf } from "~/features/documents/editor/block-problems";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockBar from "./BlockBar.vue";
import BlockFrame from "./BlockFrame.vue";
import { useCursorInside } from "./use-cursor-inside";

// `::prompt` (M25): the learner's card, its description and Copy over the prompt's text (LessonPrompt.vue). The
// description is set in the bar's settings.

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const inside = useCursorInside(props);
const { copied, copy } = useCopy();

function copyPrompt() {
  // Read from the document: `props.node` is a Vue proxy here, which ProseMirror's own walk gets wrong.
  const pos = props.getPos();
  const node = pos === undefined ? null : props.editor.state.doc.nodeAt(pos);
  if (node) void copy(node.textBetween(0, node.content.size, "\n\n", "\n"));
}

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
        data-testid="prompt-block"
      >
        <BlockBar
          node="prompt"
          :attrs="node.attrs"
          :shown="selected || inside"
          above
          @update="update"
        />
        <div
          :class="[theme.slots.root, 'mt-0 mb-0']"
          contenteditable="false"
        >
          <div :class="theme.slots.content">
            <p
              v-if="node.attrs.description"
              :class="theme.slots.description"
              data-testid="prompt-description"
            >
              {{ node.attrs.description }}
            </p>
          </div>
          <div :class="theme.slots.actions">
            <UButton
              size="sm"
              :icon="copied ? 'i-lucide-copy-check' : 'i-lucide-copy'"
              :label="copied ? 'Copied' : 'Copy'"
              @click="copyPrompt"
            />
          </div>
        </div>
        <NodeViewContent class="border border-t-0 border-default bg-elevated px-4 py-3 text-sm text-default [&>*+*]:mt-5" />
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>

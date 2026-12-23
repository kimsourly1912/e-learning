<script setup lang="ts">
import theme from "#build/ui/prose/collapsible";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { checkField } from "~/features/documents/editor/block-fields";
import { problemsOf } from "~/features/documents/editor/block-problems";
import BlockFrame from "./BlockFrame.vue";

// `::collapsible` (M25): as the learner sees it once opened, which it always is here, with its name edited where it
// shows. The name is its only setting, so it has no bar.

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const name = computed(() => String(props.node.attrs.name ?? ""));
const nameError = computed(() => checkField({ node: "collapsible", key: "name", value: name.value || null }));

function rename(value: string) {
  props.updateAttributes({ name: value === "" ? null : value });
}
</script>

<template>
  <NodeViewWrapper>
    <BlockFrame
      class="my-5"
      :problems="problems"
      :selected="selected"
    >
      <div data-testid="collapsible-block">
        <div
          class="flex items-center gap-1.5 text-sm text-muted"
          contenteditable="false"
        >
          <UIcon
            name="i-lucide-chevron-down"
            class="size-4 shrink-0 rotate-180"
          />
          <span>Hide</span>
          <UInput
            variant="none"
            size="sm"
            :model-value="name"
            :ui="{ base: 'px-0 text-sm md:text-sm field-sizing-content min-w-8 text-muted' }"
            maxlength="40"
            placeholder="details"
            aria-label="Name of the hidden part"
            data-testid="collapsible-name"
            @keydown.enter.prevent
            @update:model-value="rename(String($event))"
          />
        </div>
        <p
          v-if="nameError"
          class="text-xs text-error"
          contenteditable="false"
        >
          {{ nameError }}
        </p>
        <NodeViewContent :class="theme.slots.content" />
      </div>
    </BlockFrame>
  </NodeViewWrapper>
</template>

<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";

// A list item. A task item (`checked` true or false) draws the same box the lesson page shows, with no bullet, and the
// author ticks it here; a plain item (`checked` null) is an ordinary bullet or number.

const props = defineProps(nodeViewProps);

const isTask = computed(() => props.node.attrs.checked === true || props.node.attrs.checked === false);
const checked = computed(() => props.node.attrs.checked === true);

function toggle(value: boolean | "indeterminate") {
  props.updateAttributes({ checked: value === true });
}
</script>

<template>
  <NodeViewWrapper
    as="li"
    :data-checked="isTask ? String(checked) : undefined"
    :class="isTask ? 'flex list-none items-start gap-2' : undefined"
  >
    <span
      v-if="isTask"
      contenteditable="false"
      class="flex h-7 shrink-0 items-center"
    >
      <UCheckbox
        :model-value="checked"
        :aria-label="checked ? 'Done' : 'Not done'"
        data-testid="task-checkbox"
        @update:model-value="toggle"
      />
    </span>
    <NodeViewContent class="min-w-0 flex-1" />
  </NodeViewWrapper>
</template>

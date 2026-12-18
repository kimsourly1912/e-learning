<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { checkField } from "~/features/documents/editor/block-fields";
import { problemsOf } from "~/features/documents/editor/block-problems";

// An image (M17): an inline node, as Markdown has it, shown with a field for its description under it. The
// description is required: it is what a screen reader says and what shows if the picture can't load. The placeholder
// the Markdown box inserts ("Describe the image") is refused like an empty one.

const props = defineProps(nodeViewProps);

const problems = computed(() => problemsOf(props.decorations));
const altError = computed(() => checkField({ node: "image", key: "alt", value: props.node.attrs.alt }));

function setAlt(value: string) {
  props.updateAttributes({ alt: value });
}
</script>

<template>
  <NodeViewWrapper
    as="span"
    class="inline-block max-w-full align-top"
  >
    <span
      class="block border border-default bg-default p-2"
      :class="selected ? 'outline outline-2 outline-primary' : ''"
      contenteditable="false"
      data-testid="image-view"
    >
      <img
        :src="node.attrs.src"
        :alt="node.attrs.alt ?? ''"
        class="block h-auto max-h-80 max-w-full"
      >
      <UFormField
        label="Image description (required)"
        name="alt"
        :error="altError ?? undefined"
        size="sm"
        class="mt-2"
      >
        <UInput
          :model-value="node.attrs.alt ?? ''"
          placeholder="What the picture shows"
          class="w-full"
          data-testid="prop-alt"
          @keydown.enter.prevent
          @update:model-value="setAlt(String($event))"
        />
      </UFormField>
      <span
        aria-live="polite"
        data-testid="block-problems"
      >
        <span
          v-for="problem in problems"
          :key="problem"
          class="mt-1 block text-xs text-error"
          data-testid="block-problem"
        >{{ problem }}</span>
      </span>
    </span>
  </NodeViewWrapper>
</template>

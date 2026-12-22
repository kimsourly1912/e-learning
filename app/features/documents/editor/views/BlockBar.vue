<script setup lang="ts">
import { blockFields } from "~/features/documents/editor/block-fields";
import type { PropChange } from "~/features/documents/editor/block-fields";
import BlockProps from "./BlockProps.vue";

// The bar of a block drawn as learners see it (M24, decision 0064), in its top corner: a settings button that opens the
// catalog's own props form, the block's actions, and what is always there (a code block's language and Copy). The
// controls show on hover, on focus, or when `shown` (the block is selected or holds the cursor). The block around it
// carries `group/block`.

const props = defineProps<{
  node: string;
  attrs: Record<string, unknown>;
  only?: readonly string[];
  shown?: boolean;
  /** Sits above the block, not in its corner: a table's corner is a header cell. */
  above?: boolean;
}>();
const emit = defineEmits<{ update: [change: PropChange] }>();

const open = defineModel<boolean>("open", { default: false });
const hasSettings = computed(() => blockFields(props.node).length > 0);
const fade = computed(() => [
  "transition-opacity motion-reduce:transition-none",
  props.shown || open.value ? "opacity-100" : "opacity-0 group-hover/block:opacity-100 group-focus-within/block:opacity-100",
]);
</script>

<template>
  <div
    class="absolute z-10 flex items-center gap-0.5"
    :class="above ? 'right-0 bottom-full pb-1' : 'top-1.5 right-1.5'"
    contenteditable="false"
    data-testid="block-bar"
  >
    <div
      class="flex items-center gap-0.5 bg-default"
      :class="fade"
    >
      <slot name="actions" />
      <UPopover
        v-if="hasSettings"
        v-model:open="open"
        :content="{ align: 'end' }"
      >
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-settings-2"
          aria-label="Block settings"
          data-testid="block-settings"
        />
        <template #content>
          <div class="w-72 p-3">
            <BlockProps
              :node="node"
              :attrs="attrs"
              :only="only"
              @update="emit('update', $event)"
            />
            <slot name="settings-note" />
          </div>
        </template>
      </UPopover>
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { SELECTED_RING } from "~/features/documents/editor/selected";

// The frame of a block in the visual editor (M17): its name, optional props form, the block's own content, and the
// problems found on it. The problems sit in a polite live region that is always on the page, so a new one is read out
// at the next pause and never cuts in (role="alert" is for a refused save elsewhere; here the author is still editing).

defineProps<{
  label: string;
  icon: string;
  problems: string[];
  selected?: boolean;
  /** Only the block and its problems: a block with a bar of its own (decision 0064) draws itself. */
  bare?: boolean;
  /** Border colour token for the left edge (callouts). */
  tone?: "default" | "success" | "warning" | "error";
}>();
</script>

<template>
  <div
    class="my-3"
    :class="[
      bare ? '' : 'border border-default bg-default',
      selected ? SELECTED_RING : '',
      tone === 'success' ? 'border-l-4 border-l-success' : '',
      tone === 'warning' ? 'border-l-4 border-l-warning' : '',
      tone === 'error' ? 'border-l-4 border-l-error' : '',
    ]"
    data-testid="block-frame"
  >
    <div
      v-if="!bare"
      class="flex flex-wrap items-center gap-2 border-b border-default px-3 py-1.5 text-xs text-muted"
      contenteditable="false"
    >
      <UIcon
        :name="icon"
        class="size-4"
      />
      <span class="font-medium">{{ label }}</span>
      <slot name="actions" />
    </div>
    <div
      v-if="$slots.fields"
      class="border-b border-default p-3"
      contenteditable="false"
    >
      <slot name="fields" />
    </div>
    <div :class="bare ? '' : 'p-3'">
      <slot />
    </div>
    <div
      aria-live="polite"
      contenteditable="false"
      data-testid="block-problems"
    >
      <ul
        v-if="problems.length > 0"
        class="space-y-1 border-t border-error bg-error/10 px-3 py-2 text-xs text-error"
      >
        <li
          v-for="problem in problems"
          :key="problem"
          data-testid="block-problem"
        >
          {{ problem }}
        </li>
      </ul>
    </div>
  </div>
</template>

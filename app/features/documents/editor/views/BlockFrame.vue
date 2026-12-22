<script setup lang="ts">
import { SELECTED_RING } from "~/features/documents/editor/selected";

// What every block with a view of its own has around it (M17, M25): the selected outline and the problems found on it.
// The problems sit in a polite live region that is always on the page, so a new one is read out at the next pause and
// never cuts in (role="alert" is for a refused save elsewhere; here the author is still editing).

defineProps<{ problems: string[]; selected?: boolean }>();
</script>

<template>
  <div
    :class="selected ? SELECTED_RING : ''"
    data-testid="block-frame"
  >
    <slot />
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

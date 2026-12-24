<script setup lang="ts">
import LessonToc from "./LessonToc.vue";
import type { LessonHeading } from "~/features/documents";

// "On this page" where there is no room for its column: a button that opens the list and closes it on a choice.

defineProps<{ headings: LessonHeading[]; current: string | null }>();

const open = ref(false);
let chosen = false;

function choose() {
  chosen = true;
  open.value = false;
}

/** After a choice the button doesn't take the focus back: that would scroll the page away from the heading. */
function onCloseAutoFocus(event: Event) {
  if (chosen) event.preventDefault();
  chosen = false;
}
</script>

<template>
  <UPopover
    v-model:open="open"
    :content="{ align: 'end', onCloseAutoFocus }"
  >
    <UButton
      color="neutral"
      variant="ghost"
      size="sm"
      trailing-icon="i-lucide-chevron-down"
      label="On this page"
      data-testid="on-this-page-button"
    />
    <template #content>
      <LessonToc
        :headings="headings"
        :current="current"
        class="max-h-80 w-64 overflow-y-auto p-4"
        @select="choose"
      />
    </template>
  </UPopover>
</template>

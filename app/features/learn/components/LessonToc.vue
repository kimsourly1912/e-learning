<script setup lang="ts">
import type { LessonHeading } from "~/features/documents";

// "On this page": plain links to the lesson's headings, so they work without JavaScript. The heading being read is
// marked once the page runs.

defineProps<{ headings: LessonHeading[]; current: string | null }>();

const emit = defineEmits<{ select: [] }>();
</script>

<template>
  <nav
    aria-label="On this page"
    data-testid="on-this-page"
  >
    <p class="text-2xs font-medium uppercase tracking-label text-muted">
      On this page
    </p>
    <ul class="mt-2 text-sm">
      <li
        v-for="heading in headings"
        :key="heading.id"
      >
        <a
          :href="`#${heading.id}`"
          class="block border-l-2 py-1.5 pr-2 wrap-break-word hover:text-highlighted"
          :class="[
            heading.level === 3 ? 'pl-6' : 'pl-3',
            heading.id === current ? 'border-secondary font-medium text-highlighted' : 'border-default text-muted',
          ]"
          :aria-current="heading.id === current ? 'location' : undefined"
          @click="emit('select')"
        >{{ heading.text }}</a>
      </li>
    </ul>
  </nav>
</template>

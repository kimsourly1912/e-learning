<script setup lang="ts">
import { courseHref } from "#shared/utils/lesson-pages";

// The public page of a published course, in a new tab so the admin keeps their list. Only for a published course: the
// others answer 404 there.

defineProps<{ courseId: string; title: string }>();
</script>

<template>
  <div>
    <UButton
      :to="courseHref(courseId)"
      target="_blank"
      color="neutral"
      variant="link"
      size="xs"
      class="p-0"
      trailing-icon="i-lucide-external-link"
      label="Open course"
      :aria-label="`Open course “${title}” in a new tab`"
      data-testid="open-course"
    />
  </div>
</template>

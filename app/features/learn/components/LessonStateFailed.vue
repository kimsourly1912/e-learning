<script setup lang="ts">
// The signed-in state of a public lesson page couldn't be read (usePublicLessonState).
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <UAlert
    color="error"
    variant="subtle"
    title="Couldn't load your progress for this lesson."
    data-testid="lesson-state-failed"
  >
    <template #actions>
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        label="Try again"
        @click="emit('retry')"
      />
    </template>
  </UAlert>
</template>

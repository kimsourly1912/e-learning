<script setup lang="ts">
// Delete, for a draft only. The page asks before it deletes.

const emit = defineEmits<{ delete: [] }>();
</script>

<template>
  <h2 class="text-base font-semibold">
    Danger zone
  </h2>
  <p class="mt-1 text-sm text-muted">
    Only a draft can be deleted. Its sections, lessons and questions go with it.
  </p>
  <UButton
    class="mt-3"
    color="error"
    variant="outline"
    icon="i-lucide-trash-2"
    @click="emit('delete')"
  >
    Delete this draft
  </UButton>
</template>

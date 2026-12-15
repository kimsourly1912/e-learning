<script setup lang="ts">
// Placeholder for a bordered list of rows (courses, reports, lessons, questions). Put it inside a LoadingSkeleton.
// thumb: a cover on the left (hidden on phones, like the real one). badge: a status word. actions: icon buttons.

withDefaults(defineProps<{ rows?: number; thumb?: boolean; badge?: boolean; actions?: number; bordered?: boolean }>(), {
  rows: 3,
  thumb: false,
  badge: false,
  actions: 0,
  bordered: true,
});
</script>

<template>
  <div
    class="divide-y divide-default"
    :class="bordered ? 'border border-default bg-default' : ''"
  >
    <div
      v-for="row in rows"
      :key="row"
      class="flex items-center gap-3 p-4 sm:gap-4"
    >
      <USkeleton
        v-if="thumb"
        class="aspect-video w-20 shrink-0 motion-reduce:animate-none max-sm:hidden"
      />
      <div class="min-w-0 flex-1 space-y-2">
        <USkeleton
          class="h-4 motion-reduce:animate-none"
          :class="row % 2 === 0 ? 'w-1/2' : 'w-2/3'"
        />
        <USkeleton class="h-3 w-1/3 motion-reduce:animate-none" />
      </div>
      <USkeleton
        v-if="badge"
        class="h-5 w-16 shrink-0 motion-reduce:animate-none"
      />
      <USkeleton
        v-for="action in actions"
        :key="action"
        class="size-7 shrink-0 motion-reduce:animate-none"
      />
    </div>
  </div>
</template>

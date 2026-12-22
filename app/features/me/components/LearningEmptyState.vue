<script setup lang="ts">
import LearningStateIcon from "./LearningStateIcon.vue";

defineProps<{
  kind: "courses" | "finished" | "certificates";
  title: string;
  description: string;
  prominent?: boolean;
}>();
</script>

<template>
  <div
    class="flex gap-3 border border-default bg-default p-5"
    :class="prominent ? 'min-h-60 flex-col items-center justify-center text-center' : 'items-start'"
  >
    <LearningStateIcon :kind="kind" />
    <div>
      <component
        :is="prominent ? 'h2' : 'h3'"
        class="text-base font-semibold"
      >
        {{ title }}
      </component>
      <p class="mt-1 text-sm text-muted">
        {{ description }}
      </p>
      <div
        v-if="$slots.actions"
        class="mt-4"
      >
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

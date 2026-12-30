<script setup lang="ts">
// The one confirm step for actions that remove or hide something. Opened from code with `useConfirm()`
// (app/utils/confirm.ts), never with the browser's own confirm box. It answers true on the action button and false on
// Cancel; Escape or a click outside closes it with no answer, which `useConfirm()` reads as false.

withDefaults(defineProps<{
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  icon?: string;
  danger?: boolean;
}>(), { description: undefined, confirmLabel: "Remove", cancelLabel: "Cancel", icon: "i-lucide-trash-2", danger: true });

const emit = defineEmits<{ close: [confirmed: boolean] }>();
</script>

<template>
  <UModal
    :title="title"
    :description="description"
    :close="false"
    :ui="{ footer: 'flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end' }"
  >
    <!-- On a phone the buttons stack at full width, the action on top: the two labels don't fit beside each other. -->
    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        class="justify-center"
        :label="cancelLabel"
        data-testid="confirm-cancel"
        @click="emit('close', false)"
      />
      <UButton
        :color="danger ? 'error' : 'primary'"
        :icon="icon"
        class="justify-center"
        :label="confirmLabel"
        data-testid="confirm-accept"
        @click="emit('close', true)"
      />
    </template>
  </UModal>
</template>

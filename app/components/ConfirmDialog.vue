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
    :ui="{ footer: 'justify-end' }"  >
    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        :label="cancelLabel"
        data-testid="confirm-cancel"
        @click="emit('close', false)"
      />
      <UButton
        :color="danger ? 'error' : 'primary'"
        :icon="icon"
        :label="confirmLabel"
        data-testid="confirm-accept"
        @click="emit('close', true)"
      />
    </template>
  </UModal>
</template>

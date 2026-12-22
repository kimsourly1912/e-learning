<script setup lang="ts">
// A button that opens the file picker and emits the chosen file. The server checks the file again.
const props = defineProps<{ label: string; accept: string; loading?: boolean; disabled?: boolean; icon?: string }>();
const emit = defineEmits<{ pick: [file: File] }>();
const input = ref<HTMLInputElement | null>(null);

function onChange(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = "";
  if (file) emit("pick", file);
}
</script>

<template>
  <span>
    <input
      ref="input"
      type="file"
      class="hidden"
      :accept="props.accept"
      @change="onChange"
    >
    <UButton
      :icon="props.icon ?? 'i-lucide-upload'"
      variant="outline"
      color="neutral"
      size="sm"
      :loading="props.loading"
      :disabled="props.disabled"
      @click="input?.click()"
    >
      {{ props.label }}
    </UButton>
  </span>
</template>

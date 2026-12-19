<script setup lang="ts">
import { IMAGE_MIME_TYPES } from "#shared/courses";
import FilePickButton from "./FilePickButton.vue";

// The course cover with its upload, replace and remove buttons. The course page shows it in the aside on a wide screen
// and in a modal on a small one; the page does the saving.

const props = defineProps<{ coverUrl: string | null; uploading: boolean; readOnly?: boolean }>();
const emit = defineEmits<{ pick: [file: File]; remove: [] }>();
</script>

<template>
  <div class="space-y-3">
    <CoverImage
      :src="props.coverUrl"
      alt="Course cover"
      class="aspect-video w-full"
      :class="props.coverUrl ? 'border border-default' : ''"
    >
      <template #fallback>
        <div class="flex size-full flex-col items-center justify-center gap-1 border border-dashed border-default text-sm text-muted">
          <UIcon
            name="i-lucide-image"
            class="size-6"
          />
          No cover yet
        </div>
      </template>
    </CoverImage>
    <div
      v-if="!props.readOnly"
      class="flex flex-wrap gap-2"
    >
      <FilePickButton
        :label="props.coverUrl ? 'Replace' : 'Upload'"
        :accept="IMAGE_MIME_TYPES.join(',')"
        :loading="props.uploading"
        @pick="(file) => emit('pick', file)"
      />
      <UButton
        v-if="props.coverUrl"
        size="sm"
        variant="ghost"
        color="error"
        :disabled="props.uploading"
        @click="emit('remove')"
      >
        Remove
      </UButton>
    </div>
    <p
      v-if="!props.readOnly"
      class="text-xs text-muted"
    >
      PNG, JPEG or WebP, at most 2 MB.
    </p>
  </div>
</template>

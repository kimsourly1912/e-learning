<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { IMAGE_MIME_TYPES, coverFileSchema } from "#shared/courses";
import FilePickButton from "./FilePickButton.vue";

// The course cover with its upload, replace and remove buttons. The course page shows it in the aside on a wide screen
// and in a modal on a small one; the page does the saving. A picked file is checked here first, with the server's own
// schema: a file that is too big or of the wrong type is never sent, and the reason shows under the buttons.

const props = defineProps<{
  coverUrl: string | null;
  /** What is being saved right now, if anything. */
  saving: "upload" | "remove" | null;
  readOnly?: boolean;
}>();
const emit = defineEmits<{ pick: [file: File]; remove: [] }>();

const schema = v.object({ file: coverFileSchema });
const state = reactive<{ file: File | undefined }>({ file: undefined });
const form = useTemplateRef("form");

/** Picking a file is the submit: a cover has no save button of its own. */
async function pick(file: File) {
  state.file = file;
  await form.value?.submit();
}

function send(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  emit("pick", event.data.file);
}

function remove() {
  form.value?.clear();
  emit("remove");
}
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
    <UForm
      v-if="!props.readOnly"
      ref="form"
      v-slot="{ errors }"
      :schema="schema"
      :state="state"
      :validate-on="[]"
      data-testid="cover-form"
      @submit="send"
    >
      <UFormField
        name="file"
        help="PNG, JPEG or WebP, at most 2 MB. Wide images (16:9) fit best."
        :ui="{ help: 'text-xs' }"
      >
        <div class="flex flex-wrap gap-2">
          <FilePickButton
            :label="props.coverUrl ? 'Replace' : 'Upload'"
            :accept="IMAGE_MIME_TYPES.join(',')"
            :loading="props.saving === 'upload'"
            :disabled="props.saving !== null"
            @pick="pick"
          />
          <UButton
            v-if="props.coverUrl"
            size="sm"
            variant="ghost"
            color="error"
            :loading="props.saving === 'remove'"
            :disabled="props.saving !== null"
            data-testid="cover-remove"
            @click="remove"
          >
            Remove
          </UButton>
        </div>
        <template
          v-if="errors.length > 0"
          #error="{ error }"
        >
          <span
            role="alert"
            data-testid="cover-error"
          >{{ error }}</span>
        </template>
      </UFormField>
    </UForm>
  </div>
</template>

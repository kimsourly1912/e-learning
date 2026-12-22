<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { COVER_MAX_BYTES, IMAGE_MIME_TYPES, coverFileSchema } from "#shared/courses";
import FilePickButton from "./FilePickButton.vue";
import PictureEditor from "./PictureEditor.vue";

// The course cover with its upload, edit and remove buttons. The course page shows it in the aside on a wide screen and
// in a modal on a small one; the page does the saving. A picture opens in the picture editor first (a 16:9 crop); what
// comes out is a new picture of at most 1280 x 720, so the picked file is never sent. It is checked here with the
// server's own schema, so a file that is too big or of the wrong type is never sent, and the reason shows under the
// buttons.

const props = defineProps<{
  coverUrl: string | null;
  /** What is being saved right now, if anything. */
  saving: "upload" | "remove" | null;
  /** Another change of the course is on its way, so the cover can't change now. */
  disabled?: boolean;
  readOnly?: boolean;
}>();
const emit = defineEmits<{ pick: [file: File]; remove: [] }>();

/** A cover is stored and downloaded as it is sent, so it is made no larger than the pages need. */
const MAX_WIDTH = 1280;
const MAX_HEIGHT = 720;

const schema = v.object({ file: coverFileSchema });
const state = reactive<{ file: File | undefined }>({ file: undefined });
const form = useTemplateRef("form");
const editor = reactive<{ open: boolean; file: File | null }>({ open: false, file: null });
const loading = ref(false);
const busy = computed(() => props.saving !== null || props.disabled || loading.value);
/** The button that opened the editor gets the focus back when it closes. */
const buttons = useTemplateRef<HTMLDivElement>("buttons");
let opener: "pick" | "edit" = "pick";

function isImage(file: File) {
  return IMAGE_MIME_TYPES.some((type) => type === file.type);
}

/** A picture is sent by submitting the form: a cover has no save button of its own. */
async function submit(file: File) {
  state.file = file;
  await form.value?.submit();
}

function openEditor(file: File) {
  editor.file = file;
  editor.open = true;
}

async function pick(file: File) {
  form.value?.clear();
  opener = "pick";
  // Another type is not opened: the schema says why.
  if (!isImage(file)) return submit(file);
  openEditor(file);
}

function fail(message: string) {
  form.value?.setErrors([{ name: "file", message }]);
}

async function edit() {
  const url = props.coverUrl;
  if (!url || busy.value) return;
  form.value?.clear();
  opener = "edit";
  loading.value = true;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Cover: ${response.status}`);
    const blob = await response.blob();
    const file = new File([blob], url.split("/").pop() ?? "cover", { type: blob.type });
    if (!isImage(file)) throw new Error(`Cover: ${blob.type}`);
    openEditor(file);
  } catch {
    fail("The cover couldn't be loaded. Check your connection and try again.");
  } finally {
    loading.value = false;
  }
}

async function onDone(file: File) {
  editor.open = false;
  await submit(file);
}

function focusOpener() {
  const found = buttons.value?.querySelector<HTMLButtonElement>(`[data-opener="${opener}"] button, button[data-opener="${opener}"]`);
  found?.focus();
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
        help="PNG, JPEG or WebP. You can crop it next."
        :ui="{ help: 'text-xs' }"
      >
        <div
          ref="buttons"
          class="flex flex-wrap gap-2"
        >
          <FilePickButton
            :label="props.coverUrl ? 'Replace' : 'Upload'"
            :accept="IMAGE_MIME_TYPES.join(',')"
            :loading="props.saving === 'upload'"
            :disabled="busy"
            data-opener="pick"
            @pick="pick"
          />
          <UButton
            v-if="props.coverUrl"
            size="sm"
            variant="outline"
            color="neutral"
            icon="i-lucide-crop"
            :loading="loading"
            :disabled="busy"
            data-opener="edit"
            data-testid="cover-edit"
            @click="edit"
          >
            Edit
          </UButton>
          <UButton
            v-if="props.coverUrl"
            size="sm"
            variant="ghost"
            color="error"
            :loading="props.saving === 'remove'"
            :disabled="busy"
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
    <PictureEditor
      v-if="!props.readOnly"
      :open="editor.open"
      :file="editor.file"
      :ratio="16 / 9"
      :max-width="MAX_WIDTH"
      :max-height="MAX_HEIGHT"
      :max-bytes="COVER_MAX_BYTES"
      save-label="Save cover"
      warn-blurry
      @done="onDone"
      @cancel="editor.open = false"
      @closed="focusOpener"
    />
  </div>
</template>

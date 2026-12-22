<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as v from "valibot";
import { IMAGE_MIME_TYPES, imageLinkSchema } from "#shared/courses";
import { IMAGE_UPLOADS, hasFiles, namePopover } from "~/features/documents/editor/image-uploads";
import type { Choice, ImageProblem } from "~/features/documents/editor/image-uploads";
import PhotoSearch from "./PhotoSearch.vue";

// Where a picture comes from: a file, a link (decision 0061) or a free photo (0062). It is the whole card of a new
// picture's box, and sits in a popover for Replace. It only reports the choice.

const props = defineProps<{
  /** Only in a popover: what the popover is for, for screen readers. */
  name?: string;
  multiple?: boolean;
  /** Why the last choice didn't work. */
  problem?: ImageProblem;
}>();
const emit = defineEmits<{ pick: [choice: Choice]; retry: [] }>();

const uploads = inject(IMAGE_UPLOADS, null);

const TABS = [
  { label: "Upload", value: "upload" as const },
  { label: "Link", value: "link" as const },
  ...(uploads?.searchPhotos ? [{ label: "Pexels", value: "photos" as const }] : []),
];
const tab = ref<"upload" | "link" | "photos">("upload");
const fileInput = useTemplateRef<HTMLInputElement>("fileInput");
const dragging = ref(false);

/** The tab the last choice was made on: what went wrong with a file says nothing about a link. */
const chosenOn = ref(tab.value);
const shownProblem = computed(() => (tab.value === chosenOn.value ? props.problem : undefined));

function pick(choice: Choice) {
  chosenOn.value = tab.value;
  emit("pick", choice);
}

interface PickFilesOptions {
  files: File[];
  byButton?: boolean;
}

function pickFiles(options: PickFilesOptions) {
  const { files, byButton } = options;
  tab.value = "upload";
  if (files.length > 0) pick({ sources: props.multiple ? files : files.slice(0, 1), byButton });
}

function onFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = "";
  pickFiles({ files, byButton: true });
}

// A file can be dropped or pasted on any tab; a drag shows the drop area.
function onDragOver(event: DragEvent) {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.stopPropagation();
  dragging.value = true;
  tab.value = "upload";
}

function onDragLeave(event: DragEvent) {
  const inside = event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget);
  if (!inside) dragging.value = false;
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.stopPropagation();
  pickFiles({ files: [...(event.dataTransfer?.files ?? [])] });
}

function onPaste(event: ClipboardEvent) {
  const files = [...(event.clipboardData?.files ?? [])];
  if (files.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  pickFiles({ files });
}

const schema = v.object({ url: imageLinkSchema });
const state = reactive({ url: "" });

function onLink(event: FormSubmitEvent<v.InferOutput<typeof schema>>) {
  pick({ sources: [{ url: event.data.url }] });
}

const root = useTemplateRef<HTMLElement>("root");
onMounted(() => {
  if (props.name) void namePopover({ content: root.value, name: props.name });
});
</script>

<template>
  <div
    ref="root"
    class="@container p-3"
    :class="props.name ? 'w-80 max-w-full sm:w-96' : ''"
    data-testid="image-source"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
    @paste="onPaste"
  >
    <div class="flex">
      <PageTabs
        v-model="tab"
        :items="TABS"
        class="min-w-0 flex-1"
      />
      <div
        v-if="$slots.actions"
        class="flex items-center border-b border-default"
      >
        <slot name="actions" />
      </div>
    </div>

    <div
      v-if="tab === 'upload'"
      class="mt-3 flex flex-col items-center gap-3 border border-dashed px-4 py-6 text-center"
      :class="dragging ? 'border-primary bg-elevated' : shownProblem ? 'border-error' : 'border-accented bg-muted'"
      data-testid="image-drop"
    >
      <input
        ref="fileInput"
        type="file"
        class="hidden"
        :accept="IMAGE_MIME_TYPES.join(',')"
        :multiple="props.multiple"
        @change="onFiles"
      >
      <UIcon
        :name="shownProblem && !dragging ? 'i-lucide-circle-alert' : 'i-lucide-image'"
        class="size-6"
        :class="shownProblem && !dragging ? 'text-error' : 'text-muted'"
      />
      <p
        v-if="dragging"
        class="text-sm font-medium"
      >
        Drop to add
      </p>
      <div
        v-else-if="shownProblem"
        class="max-w-full space-y-1 text-sm"
        data-testid="image-upload-error"
      >
        <div class="truncate font-medium">
          {{ shownProblem.name }}
        </div>
        <div class="text-muted">
          {{ shownProblem.message }}
        </div>
      </div>
      <p
        v-else
        class="text-sm font-medium"
      >
        {{ props.multiple ? "Drop pictures here" : "Drop a picture here" }}
      </p>
      <div class="flex flex-wrap justify-center gap-2">
        <UButton
          v-if="shownProblem?.retry"
          size="sm"
          label="Try again"
          @click="emit('retry')"
        />
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-upload"
          :label="shownProblem ? 'Choose another' : 'Upload'"
          data-autofocus
          data-testid="image-choose"
          @click="fileInput?.click()"
        />
      </div>
      <p class="text-xs text-muted">
        PNG, JPEG or WebP. A moving picture becomes a still one.
      </p>
    </div>

    <PhotoSearch
      v-else-if="tab === 'photos'"
      @pick="pick({ sources: [$event] })"
    />

    <!-- Checked on submit only: a message that went away on blur would move the button from under the click. -->
    <UForm
      v-else
      :validate-on="[]"
      :schema="schema"
      :state="state"
      class="mt-3"
      @submit="onLink"
    >
      <UFormField
        name="url"
        help="The picture is copied into this lesson. Only use pictures you are allowed to share."
        :ui="{ help: 'text-xs' }"
      >
        <div class="flex gap-2">
          <UInput
            v-model="state.url"
            icon="i-lucide-link"
            placeholder="https://"
            aria-label="Link to a picture"
            autofocus
            class="min-w-0 flex-1"
            data-testid="image-link"
          />
          <UButton
            type="submit"
            label="Add"
          />
        </div>
      </UFormField>
    </UForm>

    <div
      v-if="shownProblem && tab !== 'upload'"
      class="mt-3 flex items-start gap-2 border border-dashed border-error p-3 text-sm"
      data-testid="image-upload-error"
    >
      <UIcon
        name="i-lucide-circle-alert"
        class="mt-0.5 size-4 shrink-0 text-error"
      />
      <div class="min-w-0 flex-1">
        {{ shownProblem.message }}
      </div>
      <UButton
        v-if="shownProblem.retry"
        color="neutral"
        variant="outline"
        size="sm"
        label="Try again"
        @click="emit('retry')"
      />
    </div>
  </div>
</template>

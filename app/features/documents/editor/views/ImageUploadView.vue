<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { IMAGE_UPLOADS } from "~/features/documents/editor/image-uploads";
import type { Choice } from "~/features/documents/editor/image-uploads";
import ImageSourcePicker from "./ImageSourcePicker.vue";

// The card a new picture starts as (decisions 0061, 0063): choose it, then a placeholder where the picture will be, or
// what went wrong. The picture itself takes its place (ImageView).

const props = defineProps(nodeViewProps);
const uploads = inject(IMAGE_UPLOADS, null);

const id = computed(() => String(props.node.attrs.id));
const state = computed(() => uploads?.states.get(id.value));
const failed = computed(() => (state.value?.status === "failed" ? state.value : undefined));
const card = useTemplateRef<HTMLElement>("card");
let focusing: ReturnType<typeof setTimeout> | undefined;

/** The menu this card came from is still closing and gives the text its focus back; the card takes it after that. */
const FOCUS_DELAY_MS = 80;

onMounted(() => {
  if (!uploads || uploads.openId.value !== id.value) return;
  uploads.openId.value = null;
  focusing = setTimeout(() => card.value?.querySelector<HTMLElement>("[data-autofocus]")?.focus(), FOCUS_DELAY_MS);
});
onBeforeUnmount(() => clearTimeout(focusing));

/** One file chosen with the button opens the picture editor first; on Cancel the card stays empty. */
async function fill(choice: Choice) {
  const { sources, byButton } = choice;
  const [first] = sources;
  if (byButton && sources.length === 1 && first instanceof File && uploads?.edit) {
    const picture = await uploads.edit(first);
    if (picture instanceof File) uploads.fill({ id: id.value, sources: [picture] });
    return;
  }
  uploads?.fill({ id: id.value, sources });
}

function retry() {
  if (failed.value) void fill({ sources: [failed.value.source] });
}
</script>

<template>
  <NodeViewWrapper>
    <div
      ref="card"
      class="my-3"
      role="group"
      aria-label="Add an image"
      contenteditable="false"
      data-testid="image-upload"
    >
      <div
        v-if="state?.status === 'uploading'"
        class="flex aspect-3/2 w-120 max-w-full flex-col items-center justify-center gap-2 bg-elevated px-4 text-sm text-muted"
        data-testid="image-uploading"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="size-5 shrink-0 animate-spin motion-reduce:animate-none"
        />
        <span class="max-w-full truncate">Adding {{ state.name }}</span>
      </div>
      <!-- Hidden, not removed, while the picture is sent: after a refusal the link or the found photos are still there. -->
      <div
        v-show="state?.status !== 'uploading'"
        class="border bg-default"
        :class="selected ? 'border-accented' : 'border-default'"
      >
        <ImageSourcePicker
          multiple
          :problem="failed"
          @pick="fill"
          @retry="retry"
        >
          <template #actions>
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-lucide-x"
              aria-label="Remove this image box"
              @click="deleteNode"
            />
          </template>
        </ImageSourcePicker>
      </div>
      <p
        aria-live="polite"
        class="sr-only"
      >
        {{ failed ? `${failed.name}: ${failed.message}` : "" }}
      </p>
    </div>
  </NodeViewWrapper>
</template>
